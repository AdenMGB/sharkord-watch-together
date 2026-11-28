const PLUGIN_ID = 'sharkord-watch-together';
const React = window.__SHARKORD_REACT__;
const ReactDOM = window.__SHARKORD_REACT_DOM__;
const store = window.__SHARKORD_STORE__;
const { actions, hooks } = store;

const TAB_WATCH = 'watch';
const TAB_WHITEBOARD = 'whiteboard';
const TAB_DICE = 'dice';

const VOICE_STAGE_SELECTOR = '[class*="group/voice-stage"]';

const usePluginState = (selector) =>
  React.useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState())
  );

const useViewingVoiceChannelId = () => {
  const selectedChannelId = usePluginState((state) => state.selectedChannelId);
  const channels = usePluginState((state) => state.channels);

  if (typeof selectedChannelId !== 'number') return undefined;

  const channel = channels.find((entry) => entry.id === selectedChannelId);

  return channel?.type === 'VOICE' ? selectedChannelId : undefined;
};

const findVoiceStage = () =>
  document.querySelector(VOICE_STAGE_SELECTOR) ?? null;

const findVoiceGrid = () => {
  const stage = findVoiceStage();

  if (!stage) return null;

  return stage.querySelector(':scope > div.grid') ?? stage.querySelector('.grid');
};

const activityLabel = (mode) => {
  if (mode === TAB_WATCH) return 'Watch Together';
  if (mode === TAB_WHITEBOARD) return 'Whiteboard';
  if (mode === TAB_DICE) return 'Dice';
  return 'Activity';
};

const useChannelActivity = (channelId) => {
  const [activity, setActivity] = React.useState(null);
  const [session, setSession] = React.useState(null);
  const [strokes, setStrokes] = React.useState([]);

  const refresh = React.useCallback(async () => {
    if (typeof channelId !== 'number') return;

    try {
      const [activityRes, sessionRes, boardRes] = await Promise.all([
        actions.executePluginAction(PLUGIN_ID, 'get-activity', { channelId }),
        actions.executePluginAction(PLUGIN_ID, 'get-session', { channelId }),
        actions.executePluginAction(PLUGIN_ID, 'get-board', { channelId })
      ]);

      setActivity(activityRes?.activity ?? null);
      setSession(sessionRes?.session ?? null);
      setStrokes(boardRes?.strokes ?? []);
    } catch {
      // ignore poll errors for spectators
    }
  }, [channelId]);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  React.useEffect(() => {
    if (typeof channelId !== 'number') return undefined;

    const poll = window.setInterval(refresh, 4000);

    return () => window.clearInterval(poll);
  }, [channelId, refresh]);

  hooks.usePush((data) => {
    if (data?.type === 'activity-layout') setActivity(data.activity ?? null);
    if (data?.type === 'watch-sync' && data.session) setSession(data.session);
    if (data?.type === 'board-update' && Array.isArray(data.strokes)) {
      setStrokes(data.strokes);
    }
  });

  return { activity, session, strokes, refresh };
};

const extractVideoId = (url) => {
  try {
    const parsed = new URL(url.trim());

    if (parsed.hostname === 'youtu.be') {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }

    return parsed.searchParams.get('v');
  } catch {
    return null;
  }
};

const WatchPanel = ({ channelId, compact }) => {
  const [url, setUrl] = React.useState('');
  const [session, setSession] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [pending, setPending] = React.useState(false);

  const loadSession = React.useCallback(async () => {
    if (!channelId) return;

    try {
      const result = await actions.executePluginAction(
        PLUGIN_ID,
        'get-session',
        { channelId }
      );

      setSession(result?.session ?? null);
    } catch {
      setSession(null);
    }
  }, [channelId]);

  React.useEffect(() => {
    loadSession();
  }, [loadSession]);

  hooks.usePush((data) => {
    if (data?.type === 'watch-sync' && data.session) setSession(data.session);
  });

  const handleSetVideo = async () => {
    setError(null);
    setPending(true);

    try {
      const result = await actions.executePluginAction(PLUGIN_ID, 'set-video', {
        channelId,
        url
      });

      setSession(result?.session ?? null);
    } catch (err) {
      setError(err?.message ?? 'Could not set video');
    } finally {
      setPending(false);
    }
  };

  const broadcastPlayback = async (playing, atSeconds) => {
    try {
      await actions.executePluginAction(PLUGIN_ID, 'sync-playback', {
        channelId,
        playing,
        atSeconds
      });
    } catch {
      // ignore
    }
  };

  const handlePlayPause = () => {
    const nextPlaying = !session?.playing;
    broadcastPlayback(nextPlaying, session?.atSeconds ?? 0);
    setSession((prev) =>
      prev ? { ...prev, playing: nextPlaying, updatedAt: Date.now() } : prev
    );
  };

  const embedSrc = session?.videoId
    ? `https://www.youtube-nocookie.com/embed/${session.videoId}?enablejsapi=0&rel=0`
    : null;

  return React.createElement(
    'div',
    {
      className: compact
        ? 'flex flex-col gap-2 w-full h-full min-h-0'
        : 'flex flex-col gap-3 w-full h-full min-h-0'
    },
    React.createElement(
      'div',
      { className: 'flex gap-2 shrink-0' },
      React.createElement('input', {
        className:
          'flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm',
        placeholder: 'YouTube URL',
        value: url,
        onChange: (event) => setUrl(event.target.value)
      }),
      React.createElement(
        'button',
        {
          type: 'button',
          className:
            'rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50',
          disabled: pending || !extractVideoId(url),
          onClick: handleSetVideo
        },
        'Set video'
      )
    ),
    embedSrc
      ? React.createElement(
          'div',
          { className: 'flex flex-col gap-2 flex-1 min-h-0' },
          React.createElement(
            'div',
            {
              className: compact
                ? 'relative flex-1 min-h-0 overflow-hidden rounded-md bg-black'
                : 'relative aspect-video w-full overflow-hidden rounded-lg bg-black'
            },
            React.createElement('iframe', {
              title: 'Watch together',
              className: 'h-full w-full',
              src: embedSrc,
              allow:
                'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
              allowFullScreen: true
            })
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              className:
                'self-start rounded-md border border-border px-3 py-1 text-sm shrink-0',
              onClick: handlePlayPause
            },
            session?.playing ? 'Pause (broadcast)' : 'Play (broadcast)'
          )
        )
      : React.createElement(
          'p',
          { className: 'text-sm text-muted-foreground' },
          'Paste a YouTube link to share with the channel.'
        ),
    error
      ? React.createElement('p', { className: 'text-sm text-destructive' }, error)
      : null
  );
};

const drawStrokes = (canvas, strokes) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  for (const stroke of strokes) {
    if (!stroke.points?.length) continue;

    context.strokeStyle = stroke.color ?? '#ffffff';
    context.lineWidth = stroke.width ?? 3;
    context.beginPath();
    context.moveTo(stroke.points[0].x, stroke.points[0].y);

    for (let index = 1; index < stroke.points.length; index += 1) {
      context.lineTo(stroke.points[index].x, stroke.points[index].y);
    }

    context.stroke();
  }
};

const WhiteboardPanel = ({ channelId, embedded }) => {
  const canvasRef = React.useRef(null);
  const drawingRef = React.useRef(false);
  const pointsRef = React.useRef([]);
  const [strokes, setStrokes] = React.useState([]);

  const loadBoard = React.useCallback(async () => {
    if (!channelId) return;

    const result = await actions.executePluginAction(PLUGIN_ID, 'get-board', {
      channelId
    });

    setStrokes(result?.strokes ?? []);
  }, [channelId]);

  React.useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  React.useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return undefined;

    const resize = () => {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      drawStrokes(canvas, strokes);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    return () => observer.disconnect();
  }, [strokes]);

  hooks.usePush((data) => {
    if (data?.type === 'board-update' && Array.isArray(data.strokes)) {
      setStrokes(data.strokes);
    }
  });

  const finishStroke = async () => {
    const points = pointsRef.current;

    if (!channelId || points.length < 2) return;

    await actions.executePluginAction(PLUGIN_ID, 'append-stroke', {
      channelId,
      stroke: { points, color: '#22d3ee', width: 3 }
    });

    pointsRef.current = [];
  };

  const onPointerDown = (event) => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    drawingRef.current = true;
    const rect = canvas.getBoundingClientRect();
    pointsRef.current = [
      { x: event.clientX - rect.left, y: event.clientY - rect.top }
    ];
  };

  const onPointerMove = (event) => {
    if (!drawingRef.current) return;

    const canvas = canvasRef.current;

    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const point = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };

    pointsRef.current = [...pointsRef.current, point];
    drawStrokes(canvas, [
      ...strokes,
      { points: pointsRef.current, color: '#22d3ee', width: 3 }
    ]);
  };

  const onPointerUp = () => {
    if (!drawingRef.current) return;

    drawingRef.current = false;
    finishStroke();
  };

  return React.createElement(
    'div',
    { className: 'flex flex-col gap-2 w-full h-full min-h-0' },
    React.createElement(
      'button',
      {
        type: 'button',
        className: 'self-start rounded-md border border-border px-3 py-1 text-sm shrink-0',
        onClick: () =>
          actions.executePluginAction(PLUGIN_ID, 'clear-board', { channelId })
      },
      'Clear board'
    ),
    React.createElement('canvas', {
      ref: canvasRef,
      className: embedded
        ? 'flex-1 min-h-[120px] w-full rounded-md bg-black touch-none'
        : 'h-64 w-full rounded-md bg-black touch-none',
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerLeave: onPointerUp
    })
  );
};

const DicePanel = ({ channelId }) => {
  const [lastRoll, setLastRoll] = React.useState(null);

  hooks.usePush((data) => {
    if (data?.type === 'dice-roll' && data.result) setLastRoll(data.result);
  });

  const roll = async (sides) => {
    try {
      const result = await actions.executePluginAction(PLUGIN_ID, 'roll-dice', {
        channelId,
        sides,
        count: 1
      });

      setLastRoll(result);
    } catch {
      // ignore
    }
  };

  return React.createElement(
    'div',
    { className: 'flex flex-col gap-3 p-1' },
    React.createElement(
      'div',
      { className: 'flex flex-wrap gap-2' },
      [6, 10, 20, 100].map((sides) =>
        React.createElement(
          'button',
          {
            key: sides,
            type: 'button',
            className: 'rounded-md border border-border px-3 py-1 text-sm',
            onClick: () => roll(sides)
          },
          `d${sides}`
        )
      )
    ),
    lastRoll
      ? React.createElement(
          'p',
          { className: 'text-sm' },
          `Rolled ${lastRoll.rolls.join(', ')} (total ${lastRoll.total})`
        )
      : React.createElement(
          'p',
          { className: 'text-sm text-muted-foreground' },
          'Everyone in the channel sees the roll.'
        )
  );
};

const ActivityBody = ({ channelId, mode, compact }) => {
  if (mode === TAB_WATCH) {
    return React.createElement(WatchPanel, { channelId, compact });
  }

  if (mode === TAB_WHITEBOARD) {
    return React.createElement(WhiteboardPanel, {
      channelId,
      embedded: true
    });
  }

  if (mode === TAB_DICE) {
    return React.createElement(DicePanel, { channelId });
  }

  return null;
};

const ActivityStreamCard = ({ channelId, mode, expanded, onToggleExpand }) => {
  const shellClass = expanded
    ? 'absolute inset-3 z-[55] flex flex-col gap-2 rounded-lg border border-border bg-card shadow-2xl overflow-hidden pointer-events-auto'
    : 'relative bg-card flex flex-col size-full min-h-[140px] rounded overflow-hidden border border-border group/activity-card pointer-events-auto';

  const stop = (event) => event.stopPropagation();

  return React.createElement(
    'div',
    {
      className: shellClass,
      onDoubleClick: onToggleExpand,
      title: 'Double-click to expand or minimize'
    },
    React.createElement(
      'div',
      {
        className:
          'flex items-center justify-between gap-2 bg-black/60 px-2 py-1 text-xs text-white shrink-0'
      },
      React.createElement(
        'span',
        { className: 'inline-flex items-center gap-1 font-medium truncate' },
        React.createElement('span', { className: 'opacity-80' }, '▣'),
        activityLabel(mode)
      ),
      React.createElement(
        'div',
        { className: 'flex gap-1' },
        React.createElement(
          'button',
          {
            type: 'button',
            className: 'rounded px-2 py-0.5 hover:bg-white/10',
            onClick: (event) => {
              stop(event);
              onToggleExpand();
            }
          },
          expanded ? 'Minimize' : 'Expand'
        )
      )
    ),
    React.createElement(
      'div',
      {
        className: expanded
          ? 'flex-1 min-h-0 overflow-auto p-3'
          : 'flex-1 min-h-0 overflow-hidden p-2',
        onClick: stop,
        onPointerDown: stop
      },
      React.createElement(ActivityBody, {
        channelId,
        mode,
        compact: !expanded
      })
    )
  );
};

const VoiceActivityGridHost = () => {
  const channelId = useViewingVoiceChannelId();
  const { activity } = useChannelActivity(channelId);
  const [gridSlot, setGridSlot] = React.useState(null);
  const [expanded, setExpanded] = React.useState(false);

  const mode = activity?.mode ?? null;
  const visible = typeof channelId === 'number' && !!mode;

  React.useEffect(() => {
    setExpanded(false);
  }, [channelId, mode]);

  React.useEffect(() => {
    if (!visible) {
      setGridSlot(null);
      return undefined;
    }

    const attach = () => {
      const grid = findVoiceGrid();

      if (!grid) return false;

      let slot = grid.querySelector('[data-sharkord-wt-activity="1"]');

      if (!slot) {
        slot = document.createElement('div');
        slot.dataset.sharkordWtActivity = '1';
        slot.className = 'min-h-0 min-w-0 h-full w-full';
        grid.appendChild(slot);
      }

      setGridSlot(slot);

      return true;
    };

    if (!attach()) {
      const timer = window.setInterval(() => {
        if (attach()) window.clearInterval(timer);
      }, 300);

      return () => window.clearInterval(timer);
    }

    return undefined;
  }, [visible, channelId, mode]);

  React.useEffect(() => {
    if (!visible) return undefined;

    return () => {
      const grid = findVoiceGrid();
      const slot = grid?.querySelector('[data-sharkord-wt-activity="1"]');
      slot?.remove();
    };
  }, [visible]);

  if (!visible || !gridSlot || !ReactDOM?.createPortal) {
    return null;
  }

  const toggleExpand = () => setExpanded((value) => !value);

  const gridCard = React.createElement(ActivityStreamCard, {
    channelId,
    mode,
    expanded: false,
    onToggleExpand: toggleExpand
  });

  const expandedOverlay =
    expanded && findVoiceStage()
      ? ReactDOM.createPortal(
          React.createElement(ActivityStreamCard, {
            channelId,
            mode,
            expanded: true,
            onToggleExpand: toggleExpand
          }),
          findVoiceStage()
        )
      : null;

  return React.createElement(
    React.Fragment,
    null,
    ReactDOM.createPortal(gridCard, gridSlot),
    expandedOverlay
  );
};

const VoiceActivitiesToolbar = ({ channelId }) => {
  const { activity, refresh } = useChannelActivity(channelId);
  const activeMode = activity?.mode ?? null;

  const setMode = async (mode) => {
    if (!channelId) return;

    const next = activeMode === mode ? null : mode;

    try {
      await actions.executePluginAction(PLUGIN_ID, 'set-activity-mode', {
        channelId,
        mode: next
      });
      await refresh();
    } catch (err) {
      console.warn('[watch-together]', err?.message ?? err);
    }
  };

  const buttonClass = (mode) =>
    [
      'h-8 min-w-8 rounded-md px-2 text-xs font-medium transition-all duration-200',
      activeMode === mode
        ? 'bg-violet-500/25 text-violet-300'
        : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80'
    ].join(' ');

  return React.createElement(
    'div',
    { className: 'flex items-center gap-0.5 mr-1' },
    React.createElement(
      'button',
      {
        type: 'button',
        className: buttonClass(TAB_WATCH),
        onClick: () => setMode(TAB_WATCH),
        title: 'Share Watch Together in the call'
      },
      'Watch'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        className: buttonClass(TAB_WHITEBOARD),
        onClick: () => setMode(TAB_WHITEBOARD),
        title: 'Share whiteboard in the call'
      },
      'Board'
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        className: buttonClass(TAB_DICE),
        onClick: () => setMode(TAB_DICE),
        title: 'Share dice in the call'
      },
      'Dice'
    )
  );
};

/** Renders for anyone viewing a voice channel (spectators included). */
const VoiceActivityTopbarHost = () =>
  React.createElement(
    'span',
    {
      className: 'sr-only',
      'aria-hidden': true
    },
    React.createElement(VoiceActivityGridHost)
  );

export const components = {
  voice_controls: [VoiceActivitiesToolbar],
  topbar_right: [VoiceActivityTopbarHost]
};