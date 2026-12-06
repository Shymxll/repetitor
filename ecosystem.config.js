module.exports = {
  apps: [{
    name: 'repetitor-ai',
    script: 'server.js',
    cwd: __dirname,
    instances: 1,
    autorestart: true,
    max_memory_restart: '600M',
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    }
  }]
};
