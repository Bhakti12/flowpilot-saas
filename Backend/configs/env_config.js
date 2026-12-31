const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const envConfig = Object.freeze({
  port: Number(process.env.PORT) || 5000,
  mongodbUrl: process.env.MONGODB_URL || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
});

module.exports = envConfig;
