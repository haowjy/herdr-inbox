# OpenUI Lang Reference — Layout

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced.

Carousel(children: any[][], variant?: "card" | "sunk") — Horizontal scrollable carousel of slide arrays.
Modal(title: string, open?: any, children: any[], size?: "sm" | "md" | "lg") — Modal dialog. open is a boolean/$variable; children render inside the modal panel.
