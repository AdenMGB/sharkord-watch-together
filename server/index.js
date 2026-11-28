const SESSION_PREFIX = 'watch-session:';
const BOARD_PREFIX = 'watch-board:';

const sessionKey = (channelId) => `${SESSION_PREFIX}${channelId}`;
const boardKey = (channelId) => `${BOARD_PREFIX}${channelId}`;

const parseYouTubeId = (url) => {
  try {
    const parsed = new URL(url.trim());

    if (parsed.hostname === 'youtu.be') {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }

    if (
      parsed.hostname.endsWith('youtube.com') ||
      parsed.hostname.endsWith('youtube-nocookie.com')
    ) {
      return parsed.searchParams.get('v');
    }
  } catch {
    return null;
  }

  return null;
};

const defaultSession = () => ({
  videoId: null,
  playing: false,
  updatedAt: Date.now(),
  updatedBy: null,
  atSeconds: 0
});

const onLoad = async (ctx) => {
  ctx.ui.enable({
    full_screen: 'USE_PLUGINS',
    voice_controls: 'JOIN_VOICE_CHANNELS'
  });

  ctx.events.on('user:left_voice', async ({ channelId }) => {
    await ctx.storage.delete(sessionKey(channelId));
    await ctx.storage.delete(boardKey(channelId));
  });

  ctx.actions.register({
    name: 'get-session',
    description: 'Read the watch session for a voice channel',
    async executes(_invoker, payload) {
      const channelId = payload?.channelId;

      if (typeof channelId !== 'number') {
        throw new Error('channelId is required');
      }

      const session =
        (await ctx.storage.get(sessionKey(channelId))) ?? defaultSession();

      return { session };
    }
  });

  ctx.actions.register({
    name: 'set-video',
    description: 'Set the YouTube video for a voice channel watch party',
    requires: 'JOIN_VOICE_CHANNELS',
    async executes(invoker, payload) {
      const channelId = payload?.channelId ?? invoker.currentVoiceChannelId;
      const url = payload?.url;

      if (typeof channelId !== 'number') {
        throw new Error('Join a voice channel first');
      }

      const videoId = parseYouTubeId(String(url ?? ''));

      if (!videoId) {
        throw new Error('Paste a valid YouTube link');
      }

      const session = {
        videoId,
        playing: false,
        updatedAt: Date.now(),
        updatedBy: invoker.userId,
        atSeconds: 0
      };

      await ctx.storage.set(sessionKey(channelId), session);
      ctx.push.toVoiceChannel(channelId, { type: 'watch-sync', session });

      return { session };
    }
  });

  ctx.actions.register({
    name: 'sync-playback',
    description: 'Broadcast play/pause/seek state to the voice channel',
    requires: 'JOIN_VOICE_CHANNELS',
    async executes(invoker, payload) {
      const channelId = payload?.channelId ?? invoker.currentVoiceChannelId;

      if (typeof channelId !== 'number') {
        throw new Error('Join a voice channel first');
      }

      const current =
        (await ctx.storage.get(sessionKey(channelId))) ?? defaultSession();

      const session = {
        ...current,
        playing: !!payload?.playing,
        atSeconds:
          typeof payload?.atSeconds === 'number'
            ? Math.max(0, payload.atSeconds)
            : current.atSeconds,
        updatedAt: Date.now(),
        updatedBy: invoker.userId
      };

      await ctx.storage.set(sessionKey(channelId), session);
      ctx.push.toVoiceChannel(channelId, { type: 'watch-sync', session });

      return { session };
    }
  });

  ctx.actions.register({
    name: 'get-board',
    description: 'Load whiteboard strokes for a voice channel',
    async executes(_invoker, payload) {
      const channelId = payload?.channelId;

      if (typeof channelId !== 'number') {
        throw new Error('channelId is required');
      }

      const strokes = (await ctx.storage.get(boardKey(channelId))) ?? [];

      return { strokes };
    }
  });

  ctx.actions.register({
    name: 'append-stroke',
    description: 'Append a stroke to the voice channel whiteboard',
    requires: 'JOIN_VOICE_CHANNELS',
    async executes(invoker, payload) {
      const channelId = payload?.channelId ?? invoker.currentVoiceChannelId;
      const stroke = payload?.stroke;

      if (typeof channelId !== 'number') {
        throw new Error('Join a voice channel first');
      }

      if (!stroke || !Array.isArray(stroke.points) || stroke.points.length < 2) {
        throw new Error('Invalid stroke');
      }

      const strokes = (await ctx.storage.get(boardKey(channelId))) ?? [];
      const next = [
        ...strokes,
        {
          points: stroke.points,
          color: stroke.color ?? '#ffffff',
          width: stroke.width ?? 3,
          userId: invoker.userId
        }
      ].slice(-500);

      await ctx.storage.set(boardKey(channelId), next);
      ctx.push.toVoiceChannel(channelId, {
        type: 'board-update',
        strokes: next
      });

      return { strokes: next };
    }
  });

  ctx.actions.register({
    name: 'clear-board',
    description: 'Clear the whiteboard for a voice channel',
    requires: 'JOIN_VOICE_CHANNELS',
    async executes(invoker, payload) {
      const channelId = payload?.channelId ?? invoker.currentVoiceChannelId;

      if (typeof channelId !== 'number') {
        throw new Error('Join a voice channel first');
      }

      await ctx.storage.set(boardKey(channelId), []);
      ctx.push.toVoiceChannel(channelId, { type: 'board-update', strokes: [] });

      return { ok: true };
    }
  });

  ctx.actions.register({
    name: 'roll-dice',
    description: 'Roll dice and broadcast the result to a voice channel',
    requires: 'JOIN_VOICE_CHANNELS',
    async executes(invoker, payload) {
      const channelId = payload?.channelId ?? invoker.currentVoiceChannelId;
      const sides = payload?.sides ?? 6;
      const count = payload?.count ?? 1;

      if (typeof channelId !== 'number') {
        throw new Error('Join a voice channel first');
      }

      const safeSides = Math.min(Math.max(Number(sides) || 6, 2), 100);
      const safeCount = Math.min(Math.max(Number(count) || 1, 1), 10);
      const rolls = Array.from({ length: safeCount }, () =>
        1 + Math.floor(Math.random() * safeSides)
      );

      const result = {
        sides: safeSides,
        rolls,
        total: rolls.reduce((sum, value) => sum + value, 0),
        userId: invoker.userId
      };

      ctx.push.toVoiceChannel(channelId, { type: 'dice-roll', result });

      return result;
    }
  });
};

export { onLoad };