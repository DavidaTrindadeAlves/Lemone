import React from "react";
import ReactDOM from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import App, { SetupScreen } from "./App";
import "./styles.css";
import "./details.css";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {publishableKey ? (
      <ClerkProvider
        publishableKey={publishableKey}
        proxyUrl={import.meta.env.VITE_CLERK_PROXY_URL || "/__clerk"}
      >
        <App />
      </ClerkProvider>
    ) : (
      <SetupScreen />
    )}
  </React.StrictMode>,
);
