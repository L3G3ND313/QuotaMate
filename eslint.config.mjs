import js from '@eslint/js'
export default [{files:['desktop/**/*.mjs','desktop/**/*.cjs'],rules:{...js.configs.recommended.rules,'no-undef':'off','no-unused-vars':['error',{args:'none'}]}}]
