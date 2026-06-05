module.exports = {
  env: {
    commonjs: true,
    es2022: true,
    mocha: true,
    node: true
  },
  extends: ['eslint:recommended'],
  parserOptions: {
    ecmaVersion: 2022
  },
  rules: {
    'no-console': 'off'
  }
};
