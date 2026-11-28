const PLUGIN_ID = 'sharkord-watch-together';
const React = window.__SHARKORD_REACT__;
const { actions, hooks } = window.__SHARKORD_STORE__;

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

const WatchPanel = ({ channelId }) => {
  const [url, setUrl] = React.useState('');
  const [session, setSession] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [pending, setPending] = React.useState(false);
  const iframeRef = React.useRef(null);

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

  return React.createElement(
    'div',
    { className: 'flex flex-col gap-3 p-3 w-full max-w-2xl' },
    React.createElement(
      'div',
      { className: 'flex gap-2' },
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
        { className: 'flex flex-col gap-2' },
        React.createElement(
          'div',
          {
            className:
              'relative aspect-video w-full overflow-hidden rounded-lg bg-black',
            ref: iframeRef
          },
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
          { className: 'flex gap-2' },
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
            'Playback sync is best-effort: everyone should press play on the embed when the host starts.'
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

const VoiceWatchControls = ({ channelId }) =>
  React.createElement(WatchPanel, { channelId });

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

const WhiteboardPanel = ({ channelId }) => {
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

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    drawStrokes(canvas, strokes);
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

  return React.createElement(
    'div',
    { className: 'flex flex-col gap-2 p-3 w-full h-full' },
    React.createElement(
      'button',
      {
        type: 'button',
        className: 'self-start rounded-md border border-border px-3 py-1 text-sm',
        onClick: () =>
          actions.executePluginAction(PLUGIN_ID, 'clear-board', { channelId })
      },
      'Clear board'
    ),
    React.createElement('canvas', {
      ref: canvasRef,
      className: 'h-96 w-full rounded-lg bg-black touch-none',
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerLeave: onPointerUp
    })
  );
};

const WatchPage = () => {
  const store = window.__SHARKORD_STORE__;
  const [voiceChannelId, setVoiceChannelId] = React.useState(
    () => store.getState().currentVoiceChannelId
  );

  React.useEffect(() => {
    return store.subscribe(() => {
      setVoiceChannelId(store.getState().currentVoiceChannelId);
    });
  }, []);

  return React.createElement(WatchPanel, { channelId: voiceChannelId });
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
    { className: 'flex flex-col gap-3 p-3' },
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

const DicePage = () => {
  const store = window.__SHARKORD_STORE__;
  const [voiceChannelId, setVoiceChannelId] = React.useState(
    () => store.getState().currentVoiceChannelId
  );

  React.useEffect(() => {
    return store.subscribe(() => {
      setVoiceChannelId(store.getState().currentVoiceChannelId);
    });
  }, []);

  return React.createElement(DicePanel, { channelId: voiceChannelId });
};

const WhiteboardPage = () => {
  const store = window.__SHARKORD_STORE__;
  const [voiceChannelId, setVoiceChannelId] = React.useState(
    () => store.getState().currentVoiceChannelId
  );

  React.useEffect(() => {
    return store.subscribe(() => {
      setVoiceChannelId(store.getState().currentVoiceChannelId);
    });
  }, []);

  return React.createElement(WhiteboardPanel, { channelId: voiceChannelId });
};

export const pages = [
  {
    id: 'watch',
    label: 'Watch Together',
    component: WatchPage
  },
  {
    id: 'whiteboard',
    label: 'Whiteboard',
    component: WhiteboardPage
  },
  {
    id: 'dice',
    label: 'Dice',
    component: DicePage
  }
];

export const components = {
  voice_controls: [VoiceWatchControls]
};