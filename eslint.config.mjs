import { dirname, relative, resolve, sep } from "node:path";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

// https://eslint.org/docs/latest/extend/custom-rules
const packageBoundary = {
  create(context) {
    const file = context.filename;
    const [group, name] = relative(import.meta.dirname, file).split(sep);
    const root = resolve(import.meta.dirname, group, name);

    function check(source) {
      const specifier =
        source?.type === "TemplateLiteral" ? source.quasis[0].value.cooked : source?.value;
      if (typeof specifier !== "string" || !/^\.{1,2}(?:[/\\]|$)/.test(specifier)) return;
      const target = resolve(dirname(file), specifier.replaceAll("\\", "/"));
      if (target !== root && !target.startsWith(root + sep)) {
        context.report({
          node: source,
          message: "Use a package export for imports outside this package.",
        });
      }
    }

    return {
      "ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression": (node) =>
        check(node.source),
      "CallExpression[callee.name='require'], CallExpression[callee.object.name='require'][callee.property.name='resolve']":
        (node) => check(node.arguments[0]),
      TSImportType: (node) => check(node.source ?? node.argument?.literal),
      TSExternalModuleReference: (node) => check(node.expression),
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/out/**",
      "**/.studio/**",
      "**/.claude/**",
      "**/coverage/**",
      "**/next-env.d.ts",
    ],
  },
  js.configs.recommended,
  {
    files: ["{apps,packages}/*/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    plugins: { studio: { rules: { "package-boundary": packageBoundary } } },
    rules: { "studio/package-boundary": "error" },
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // A dropped promise in an activity or workflow is a lost retry or a lost write.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Config files sit outside every package tsconfig.
    files: ["**/*.mjs", "**/*.cjs", "**/*.js"],
    ...tseslint.configs.disableTypeChecked,
  },
);
