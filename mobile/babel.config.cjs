const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseEnv } = require('node:util');

const publicKeys = new Set(['API_URL', 'GOOGLE_WEB_CLIENT_ID', 'FIREBASE_API_KEY',
  'FIREBASE_PROJECT_ID', 'FIREBASE_APP_ID', 'SUPABASE_PUBLISHABLE_KEY'].map(key => `APP_PUBLIC_${key}`));

module.exports = function configure(api) {
  api.cache(false);
  const envFile = join(__dirname, '.env.local');
  const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  function publicValue(key) {
    const legacy = key.replace(/^APP_PUBLIC_/, 'EXPO_PUBLIC_');
    return process.env[key] ?? env[key] ?? process.env[legacy] ?? env[legacy];
  }
  const androidFile = join(__dirname, 'android', 'app', 'google-services.json');
  let googleClientId = publicValue('APP_PUBLIC_GOOGLE_WEB_CLIENT_ID');
  if (!googleClientId && existsSync(androidFile)) {
    const config = JSON.parse(readFileSync(androidFile, 'utf8'));
    if (config.project_info?.project_id === publicValue('APP_PUBLIC_FIREBASE_PROJECT_ID')) {
      const app = config.client?.find(item => item.client_info?.android_client_info?.package_name === 'org.levelmaxing.app');
      googleClientId = app?.oauth_client?.find(client => client.client_type === 3)?.client_id;
    }
  }
  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: [function publicEnvironment({ types }) {
      return { visitor: { MemberExpression(path) {
        const node = path.node;
        if (node.computed || !types.isIdentifier(node.property) || !publicKeys.has(node.property.name)) return;
        if (!types.isMemberExpression(node.object) || node.object.computed ||
          !types.isIdentifier(node.object.object, { name: 'process' }) ||
          !types.isIdentifier(node.object.property, { name: 'env' })) return;
        const key = node.property.name;
        const value = key === 'APP_PUBLIC_GOOGLE_WEB_CLIENT_ID' ? googleClientId : publicValue(key);
        path.replaceWith(value === undefined ? types.unaryExpression('void', types.numericLiteral(0)) : types.stringLiteral(value));
      } } };
    }],
  };
};
