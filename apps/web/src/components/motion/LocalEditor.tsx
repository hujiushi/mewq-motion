import { lazy } from "react";

export const LocalEditor = lazy(async () => ({
  default: (await import("./MewqQuickEdit")).MewqQuickEdit,
}));
