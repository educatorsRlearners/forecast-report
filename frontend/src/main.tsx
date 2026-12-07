import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";
import "../_ds/classical-fca25eeb-f46c-4de5-a074-d7ad978d244f/styles.css";
import "../_ds/dark.css";
import "./app.css";
import { App } from "./App";
import { AppProviders } from "./AppProviders";

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProviders queryClient={queryClient}>
      <App />
    </AppProviders>
  </StrictMode>,
);
