import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";

// Flat config, which is the only format ESLint 9 and later read. The rules are the ones
// .eslintrc.json carried: recommended, with prettier last to switch off everything it
// formats, and three exceptions the sources rely on.
export default [
  js.configs.recommended,
  prettier,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {...globals.browser, ...globals.node},
    },
    rules: {
      "no-dupe-keys": "off",
      "no-constant-condition": "off",
      "no-empty": "off",
    },
  },
];
