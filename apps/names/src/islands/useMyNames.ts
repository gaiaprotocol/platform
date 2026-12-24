import { useSession } from "@gaiaprotocol/wallet";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import type { MyNames } from "../lib/names.ts";

const keyFor = (accountId: string | undefined) => ["my-names", accountId];

/** The signed-in person's names. */
export function useMyNames() {
  const { account } = useSession();
  return useQuery({
    queryKey: keyFor(account?.id),
    queryFn: api.myNames,
    enabled: account !== null,
  });
}

/** Takes in what the API answered to a change, and has everything about names looked up again. */
export function useNamesChanged() {
  const { account } = useSession();
  const queryClient = useQueryClient();
  return async (mine: MyNames) => {
    queryClient.setQueryData(keyFor(account?.id), mine);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["name"] }),
      queryClient.invalidateQueries({ queryKey: ["search"] }),
    ]);
  };
}
