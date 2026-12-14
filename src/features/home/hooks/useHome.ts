import { useState } from "react";

export function useHome() {
  const [value, setValue] = useState("");
  return { value, setValue };
}
