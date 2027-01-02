import type { Theme } from "vitepress";
import theme from "vitepress/theme";
import "@fontsource-variable/schibsted-grotesk";
import Diagram from "./Diagram";
import "./tables.css";

export default {
  extends: theme,
  enhanceApp: ({ app }) => void app.component("Diagram", Diagram),
} satisfies Theme;
