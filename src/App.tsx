import { useGameSocket } from './hooks/useGameSocket';
import { TvStage } from './components/TvStage';
import { PlayerController } from './components/PlayerController';

export function App() {
  const isPlayerRoute = window.location.pathname.startsWith('/play');
  const { state, connected, identity, hostAuthError, send, joinAsPlayer } = useGameSocket(
    isPlayerRoute ? 'player' : 'tv'
  );

  if (!state) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#06110e] text-center text-[#f7f4ec]">
        <div className="text-6xl animate-float">🎄</div>
        <div className="font-display text-3xl font-extrabold gold-shimmer">
          The Christmas Championship
        </div>
        <div className="text-sm font-semibold text-white/60">
          {connected ? 'Loading stage…' : 'Connecting to Living Room Server…'}
        </div>
      </div>
    );
  }

  if (isPlayerRoute) {
    return (
      <PlayerController
        state={state}
        connected={connected}
        identity={identity}
        hostAuthError={hostAuthError}
        send={send}
        joinAsPlayer={joinAsPlayer}
      />
    );
  }

  return <TvStage state={state} connected={connected} send={send} />;
}

export default App;
