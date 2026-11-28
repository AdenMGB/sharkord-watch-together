const PLUGIN_ID = 'sharkord-watch-together';
const React = window.__SHARKORD_REACT__;
const ReactDOM = window.__SHARKORD_REACT_DOM__;
const store = window.__SHARKORD_STORE__;
const { actions, hooks } = store;

const usePluginState = (selector) =>
  React.useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState())
  );

const TAB_WATCH = 'watch';
const TAB_WHITEBOARD = 'whiteboard';
const TAB_DICE = 'dice';

const VOICE_STAGE_SELECTOR = '[class*="group/voice-stage"]';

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

const useVoiceStageMount = (channelId, activeTab) => {
  const selectedChannelId = usePluginState((state) => state.selectedChannelId);
  const [mount, setMount] = React.useState(null);

  const shouldShow =
    activeTab !== null &&
    typeof channelId === 'number' &&
    selectedChannelId === channelId;

  React.useEffect(() => {
    if (!shouldShow) {
      setMount(null);
      return;
    }

    const pickTarget = () =>
      document.querySelector(VOICE_STAGE_SELECTOR) ??
      document.querySelector('main');

    setMount(pickTarget());

    const timer = window.setInterval(() => {
      const next = pickTarget();
      setMount((prev) => (prev === next ? prev : next));
    }, 500);

    return () => window.clearInterval(timer);
  }, [shouldShow, channelId, selectedChannelId, activeTab]);

  return { shouldShow, mount };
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
    if (!data || data.type !== 'watch-sync') return;
    if (data.session) setSession(data.session);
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
    if (!channelId) return;

    try {
      await actions.executePluginAction(PLUGIN_ID, 'sync-playback', {
        channelId,
        playing,
        atSeconds
      });
    } catch {
      // ignore transient sync errors
    }
  };

  const handlePlayPause = () => {
    const nextPlaying = !session?.playing;
    broadcastPlayback(nextPlaying, session?.atSeconds ?? 0);
    setSession((prev) =>
      prev ? { ...prev, playing: nextPlaying, updatedAt: Date.now() } : prev
    );
  };

  if (!channelId) {
    return React.createElement(
      'p',
      { className: 'text-sm text-muted-foreground' },
      'Join a voice channel to start Watch Together.'
    );
  }

  const embedSrc = session?.videoId
    ? `https://www.youtube-nocookie.com/embed/${session.videoId}?enablejsapi=0&rel=0`
    : null;

  const videoClass = compact
    ? 'relative aspect-video w-full overflow-hidden rounded-lg bg-black max-h-[min(50vh,420px)]'
    : 'relative aspect-video w-full flex-1 min-h-0 overflow-hidden rounded-lg bg-black';

  return React.createElement(
    'div',
    {
      className: compact
        ? 'flex flex-col gap-3 w-full'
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
    session?.videoId
      ? React.createElement(
          'div',
          { className: 'flex flex-col gap-2 min-h-0 flex-1' },
          React.createElement(
            'div',
            { className: videoClass },
            embedSrc
              ? React.createElement('iframe', {
                  title: 'Watch together',
                  className: 'h-full w-full',
                  src: embedSrc,
                  allow:
                    'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
                  allowFullScreen: true
                })
              : null
          ),
          React.createElement(
            'div',
            { className: 'flex gap-2 shrink-0' },
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'rounded-md border border-border px-3 py-1 text-sm',
                onClick: handlePlayPause
              },
              session.playing ? 'Pause (broadcast)' : 'Play (broadcast)'
            ),
            React.createElement(
              'span',
              { className: 'text-xs text-muted-foreground self-center' },
              'Playback sync is best-effort.'
            )
          )
        )
      : React.createElement(
          'p',
          { className: 'text-sm text-muted-foreground' },
          'No video selected for this voice channel.'
        ),
    error
      ? React.createElement(
          'p',
          { className: 'text-sm text-destructive' },
          error
        )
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

    if (!canvas) return;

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
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    pointsRef.current = [{ x, y }];
  };

  const onPointerMove = (event) => {
    if (!drawingRef.current) return;

    const canvas = canvasRef.current;

    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    pointsRef.current = [...pointsRef.current, { x, y }];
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

  if (!channelId) {
    return React.createElement(
      'p',
      { className: 'text-sm text-muted-foreground' },
      'Join a voice channel to use the whiteboard.'
    );
  }

  const canvasClass = embedded
    ? 'flex-1 w-full min-h-[200px] rounded-lg bg-black touch-none'
    : 'h-96 w-full rounded-lg bg-black touch-none';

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
      className: canvasClass,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerLeave: onPointerUp
    })
  );
};

const DicePanel = ({ channelId }) => {
  const [lastRoll, setLastRoll] = React.useState(null);
  const [error, setError] = React.useState(null);

  hooks.usePush((data) => {
    if (data?.type === 'dice-roll' && data.result) {
      setLastRoll(data.result);
    }
  });

  const roll = async (sides) => {
    if (!channelId) return;

    setError(null);

    try {
      const result = await actions.executePluginAction(
        PLUGIN_ID,
        'roll-dice',
        { channelId, sides, count: 1 }
      );

      setLastRoll(result);
    } catch (err) {
      setError(err?.message ?? 'Roll failed');
    }
  };

  if (!channelId) {
    return React.createElement(
      'p',
      { className: 'text-sm text-muted-foreground' },
      'Join a voice channel to roll dice with everyone there.'
    );
  }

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
          'Rolls are shared with everyone in the voice channel.'
        ),
    error
      ? React.createElement(
          'p',
          { className: 'text-sm text-destructive' },
          error
        )
      : null
  );
};

const tabButtonClass = (active) =>
  [
    'rounded-md px-3 py-1.5 text-sm transition-colors duration-200',
    active
      ? 'bg-primary text-primary-foreground'
      : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
  ].join(' ');

const ActivitiesOverlay = ({ channelId, activeTab, onClose }) => {
  let body = null;

  if (activeTab === TAB_WATCH) {
    body = React.createElement(WatchPanel, { channelId, compact: false });
  } else if (activeTab === TAB_WHITEBOARD) {
    body = React.createElement(WhiteboardPanel, { channelId, embedded: true });
  } else if (activeTab === TAB_DICE) {
    body = React.createElement(DicePanel, { channelId });
  }

  return React.createElement(
    'div',
    {
      className:
        'absolute inset-3 z-50 flex flex-col gap-3 rounded-xl border border-border bg-background/95 p-4 shadow-2xl backdrop-blur-md pointer-events-auto'
    },
    React.createElement(
      'div',
      { className: 'flex items-center justify-between gap-2 shrink-0' },
      React.createElement(
        'div',
        { className: 'flex flex-wrap gap-1' },
        React.createElement(
          'span',
          { className: 'text-sm font-medium text-foreground mr-2 self-center' },
          'Activities'
        )
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className:
            'rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground',
          onClick: onClose,
          'aria-label': 'Close activities'
        },
        'Close'
      )
    ),
    React.createElement(
      'div',
      { className: 'flex-1 min-h-0 overflow-auto' },
      body
    )
  );
};

const VoiceActivities = ({ channelId }) => {
  const [activeTab, setActiveTab] = React.useState(null);
  const { shouldShow, mount } = useVoiceStageMount(channelId, activeTab);

  const toggleTab = (tab) => {
    setActiveTab((current) => (current === tab ? null : tab));
  };

  const toolbarButtonClass = (tab) =>
    [
      'h-8 min-w-8 rounded-md px-2 text-xs font-medium transition-all duration-200',
      activeTab === tab
        ? 'bg-violet-500/25 text-violet-300'
        : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-secondary/80'
    ].join(' ');

  const portal =
    shouldShow && mount && ReactDOM?.createPortal
      ? ReactDOM.createPortal(
          React.createElement(ActivitiesOverlay, {
            channelId,
            activeTab,
            onClose: () => setActiveTab(null)
          }),
          mount
        )
      : null;

  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      'div',
      { className: 'flex items-center gap-0.5 mr-1', title: 'Voice activities' },
      React.createElement(
        'button',
        {
          type: 'button',
          className: toolbarButtonClass(TAB_WATCH),
          onClick: () => toggleTab(TAB_WATCH),
          title: 'Watch Together'
        },
        'Watch'
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: toolbarButtonClass(TAB_WHITEBOARD),
          onClick: () => toggleTab(TAB_WHITEBOARD),
          title: 'Whiteboard'
        },
        'Board'
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: toolbarButtonClass(TAB_DICE),
          onClick: () => toggleTab(TAB_DICE),
          title: 'Dice'
        },
        'Dice'
      )
    ),
    portal
  );
};

export const components = {
  voice_controls: [VoiceActivities]
};