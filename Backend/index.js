const express = require('express');
const envConfig = require('./configs/env_config');
const connectMongoDB = require('./configs/mongodb_connection');
const { sendSuccess } = require('./configs/response');
const { notFoundHandler, errorHandler } = require('./configs/error_handler');
const { setupSwagger } = require('./configs/swagger');

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

setupSwagger(app);

app.get('/health', (_req, res) => {
  return sendSuccess(res, {
    message: 'Server is healthy',
    data: {
      environment: envConfig.nodeEnv,
      uptime: process.uptime(),
    },
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

async function startServer() {
  try {
    await connectMongoDB();
    app.listen(envConfig.port, () => {
      console.log(`Server running on port ${envConfig.port} (${envConfig.nodeEnv})`);
    });
  } catch (error) {
    console.error('Failed to initialize backend:', error.message);
    process.exit(1);
  }
}

startServer();

module.exports = app;
