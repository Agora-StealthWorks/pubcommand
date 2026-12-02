import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Channels in CSS variables (globals.css), so the app's dark theme can swap them.
        ink: "rgb(var(--pc-ink) / <alpha-value>)",
        muted: "rgb(var(--pc-muted) / <alpha-value>)",
        line: "rgb(var(--pc-line) / <alpha-value>)",
        canvas: "rgb(var(--pc-canvas) / <alpha-value>)",
        accent: "rgb(var(--pc-accent) / <alpha-value>)",
      },
    },
  },
  plugins: [],
} satisfies Config;
