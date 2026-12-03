/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2024 Dennis Rosenbaum (original MMM-Template)
 * Copyright (c) 2026 Scott Walsh (modifications)
 * Modified 2026-11-26: licensing notices.
 * Original MIT licence: LICENSES/MIT-Template.txt
 * GPLv3 licence: LICENSE
 */

import css from "@eslint/css"
import { defineConfig } from "eslint/config"
import globals from "globals"
import js from "@eslint/js"
import markdown from "@eslint/markdown"
import stylistic from "@stylistic/eslint-plugin"

export default defineConfig([
  { ignores: ["localplanning/**"] },
  { files: ["**/*.css"], plugins: { css }, language: "css/css", extends: ["css/recommended"] },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      globals: {
        ...globals.browser,
        ...globals.node,
        Log: "readonly",
        Module: "readonly",
      },
    },
    plugins: { js, "@stylistic": stylistic },
    extends: ["js/recommended", "@stylistic/recommended"],
    rules: {
      "@stylistic/brace-style": ["error", "1tbs", { allowSingleLine: true }],
      "@stylistic/comma-dangle": ["error", "only-multiline"],
      // Allow grouped object properties and wrapped call arguments.
      "@stylistic/list-style": ["error", { overrides: { ObjectExpression: "off", ObjectPattern: "off", CallExpression: "off" } }],
      "@stylistic/max-statements-per-line": ["error", { max: 2 }],
      "@stylistic/quotes": ["error", "double"]
    }
  },
  { files: ["**/*.md"], plugins: { markdown }, language: "markdown/gfm", extends: ["markdown/recommended"] },
])
