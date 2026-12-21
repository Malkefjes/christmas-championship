import {useEffect} from 'react';
import {Language} from './language';
import { useGameSocket } from './hooks/useGameSocket';
import { TvStage } from './components/TvStage';
import { PlayerController } from './components/PlayerController';

export function App() {
  const isPlayerRoute = window.location.pathname.startsWith('/play');
  const { state, connected, identity, hostAuthError, nameTaken, send, joinAsPlayer } = useGameSocket(
    isPlayerRoute ? 'player' : 'tv'
  );

  const locale=state?.i18n.locale ?? (state?'en-US':'nb-NO');
  useEffect(()=>{
    document.documentElement.lang=locale;
    document.title=state?.i18n['app.title'] ?? 'Julemesterskapet';
  },[locale,state?.i18n['app.title']]);
  if (!state) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#06110e] text-center text-[#f7f4ec]">
        <div className="font-display text-3xl font-extrabold gold-shimmer">
          Julemesterskapet
        </div>
        <div className="text-sm font-semibold text-white/50">
          {connected ? 'Laster inn …' : 'Kobler til …'}
        </div>
      </div>
    );
  }

  if (isPlayerRoute) {
    return (
      <Language.Provider value={locale}><PlayerController
        state={state}
        connected={connected}
        identity={identity}
        nameTaken={nameTaken}
        hostAuthError={hostAuthError}
        send={send}
        joinAsPlayer={joinAsPlayer}
      /></Language.Provider>
    );
  }

  return <Language.Provider value={locale}><TvStage state={state} connected={connected} send={send} /></Language.Provider>;
}

export default App;
