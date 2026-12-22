import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

// Two audiences, two sidebars. Add new pages here as well as in docs/.
const sidebars: SidebarsConfig = {
  userGuide: [
    "user-guide/index",
    "user-guide/canvases",
    "user-guide/canvas",
    "user-guide/sticky-notes",
    "user-guide/diagrams",
    "user-guide/widgets",
    "user-guide/3d-models",
    "user-guide/checklists",
    "user-guide/videos",
    "user-guide/pictures",
    "user-guide/shapes-and-text",
    "user-guide/layers",
    "user-guide/ai-assistant-widget",
    "user-guide/highlighter",
    "user-guide/adding-comments",
    "user-guide/conversations",
    "user-guide/thread-views",
    "user-guide/finding-and-resolving",
    "user-guide/playback",
    "user-guide/shortcuts",
    "user-guide/ai-assistants",
    "user-guide/faq",
    "user-guide/screens",
  ],
  technical: [
    "technical/index",
    "technical/local-development",
    "technical/project-structure",
    "technical/data-model",
    "technical/realtime-protocol",
    "technical/asyncapi",
    "technical/mcp",
    "technical/ai-assistant",
    "technical/canvas",
    "technical/live-data",
    "technical/client",
    "technical/deployment",
    "technical/website",
    "technical/documentation",
    "technical/images",
  ],
};

export default sidebars;
