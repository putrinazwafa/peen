import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-plus-jakarta)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-quicksand)", "var(--font-plus-jakarta)", "sans-serif"],
      },
      boxShadow: {
        soft: "0 10px 30px -12px rgba(15, 23, 42, 0.08)",
        "pink-soft": "0 12px 32px -12px rgba(236, 72, 153, 0.18)",
        "cream-soft": "0 12px 32px -12px rgba(139, 90, 60, 0.16)",
        "sky-soft": "0 12px 32px -12px rgba(56, 189, 248, 0.2)",
      },
    },
  },
  plugins: [],
};

export default config;
