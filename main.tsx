import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import NeonHoops from "./app/NeonHoops";
import "./app/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NeonHoops />
  </StrictMode>,
);
