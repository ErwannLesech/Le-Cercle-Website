import { useEffect, useState } from "react";

export function useMockData<T>(loader: () => Promise<T>, initial: T) {
  const [data, setData] = useState(initial);
  useEffect(() => {
    let active = true;
    loader().then((result) => {
      if (active) setData(result);
    });
    return () => {
      active = false;
    };
  }, [loader]);
  return data;
}
