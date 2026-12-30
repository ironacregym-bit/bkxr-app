import { createContext, useContext } from "react";

export const CoachShellContext = createContext(false);

/** True inside the coach sidebar layout, where the member bottom navigation is not shown. */
export const useInCoachShell = () => useContext(CoachShellContext);
