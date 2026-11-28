import { Outlet } from "react-router";
import { AppGate } from "../AppGate";

/** Rotas #/o/:orgKey/formularios/*. */
export function FormsLayout() {
  return (
    <AppGate app="formularios">
      {/* Cantos mais retos no app inteiro (inputs, botões, cartões). */}
      <div>
        <Outlet />
      </div>
    </AppGate>
  );
}
