import { useData } from "vitepress";
import { defineComponent, h, onMounted, ref, watch } from "vue";

let made = 0;
/** A diagram from a ```mermaid block. The library is large, so it is loaded only on pages that have one. */
export default defineComponent({
  props: { code: { type: String, required: true } },
  setup(props) {
    const { isDark } = useData();
    const svg = ref("");
    const draw = async () => {
      const { default: mermaid } = await import("mermaid");
      const ink = isDark.value ? "#dfe7e3" : "#1c2b26";
      const paper = isDark.value ? "#1f2b27" : "#e9f3ee";
      const line = isDark.value ? "#7fd1b5" : "#0b5b46";
      mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        themeVariables: {
          fontFamily: "inherit",
          primaryColor: paper,
          primaryTextColor: ink,
          primaryBorderColor: line,
          lineColor: line,
          textColor: ink,
          clusterBkg: "transparent",
          clusterBorder: line,
          edgeLabelBackground: isDark.value ? "#1b1b1f" : "#ffffff",
          actorTextColor: ink,
          signalTextColor: ink,
          labelTextColor: ink,
        },
      });
      svg.value = (await mermaid.render(`diagram-${++made}`, decodeURIComponent(props.code))).svg;
    };
    onMounted(draw);
    watch(isDark, draw);
    return () => h("div", { class: "diagram", innerHTML: svg.value });
  },
});
