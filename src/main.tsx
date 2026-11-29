import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AuthProvider } from "./backend/AuthContext";
import { supabaseAppServices } from "./backend/servicesAdapter";
import "./index.css";
import "./dark.css";
import "./ui/headers.css";
import "./ui/motion.css";
import "./ui/map-pins.css";
import "./ui/mobile-fixes.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <App services={supabaseAppServices} />
    </AuthProvider>
  </React.StrictMode>,
);
