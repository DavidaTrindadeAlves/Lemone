import React from "react";
import ReactDOM from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import App, { SetupScreen } from "./App";
import "./styles.css";
import "./details.css";
import "./brand.css";
import "./store.css";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Lemonê render error:", error, errorInfo.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f8f8f4", color: "#34382f", fontFamily: "sans-serif" }}>
          <section role="alert" style={{ maxWidth: 480, padding: 32, border: "1px solid #e8e5dc", borderRadius: 20, background: "#fff", textAlign: "center" }}>
            <p style={{ margin: "0 0 8px", fontSize: 24, fontWeight: 700 }}>Lemonê</p>
            <h1 style={{ margin: "0 0 12px", fontSize: 20 }}>Não foi possível abrir o painel</h1>
            <p style={{ margin: "0 0 20px", lineHeight: 1.5 }}>{this.state.error.message || "Ocorreu um erro inesperado ao carregar a página."}</p>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: "10px 18px", border: 0, borderRadius: 10, background: "#52694e", color: "#fff", fontWeight: 600 }}>
              Tentar novamente
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <AppErrorBoundary>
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
    </React.StrictMode>
  </AppErrorBoundary>,
);
