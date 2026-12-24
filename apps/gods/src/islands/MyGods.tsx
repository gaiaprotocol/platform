import { askToSignIn, useSession } from "@gaiaprotocol/wallet";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import { links } from "../lib/links.ts";
import { GodCard } from "./GodCard.tsx";
import { Providers } from "./Providers.tsx";

export default function MyGods() {
  return (
    <Providers>
      <MyGodsInner />
    </Providers>
  );
}

function MyGodsInner() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const mine = useQuery({
    queryKey: ["my-gods", session.account?.id],
    queryFn: api.myGods,
    enabled: signedIn,
  });

  if (session.status === "checking") return <div className="h-40" />;
  if (!signedIn) {
    return (
      <div className="frame mx-auto max-w-lg p-8 text-center">
        <p className="text-muted">
          Sign in with the wallet that holds your gods to see them here and change their look.
        </p>
        <button type="button" className="btn btn-action mt-6" onClick={askToSignIn}>
          Sign in
        </button>
      </div>
    );
  }
  if (mine.isPending) return <p className="text-muted">Looking for your gods…</p>;
  if (mine.error)
    return (
      <p role="alert" className="text-terracotta">
        Your gods could not be loaded. Reload to try again.
      </p>
    );
  if (mine.data.gods.length === 0) {
    return (
      <div className="frame mx-auto max-w-lg p-8 text-center">
        <p className="text-muted">
          None of your wallets holds a god yet. A god you just bought shows up within about ten
          minutes.
        </p>
        <a href={links.opensea} className="btn btn-line mt-6">
          Find one on OpenSea
        </a>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {mine.data.gods.map((god) => (
        <li key={god.id}>
          <GodCard god={god} />
        </li>
      ))}
    </ul>
  );
}
