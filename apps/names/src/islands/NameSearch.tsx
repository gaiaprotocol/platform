import { Providers } from "./Providers.tsx";
import { Search } from "./Search.tsx";

export default function NameSearch() {
  return (
    <Providers>
      <Search focus />
    </Providers>
  );
}
