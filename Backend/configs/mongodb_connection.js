const mongoose = require('mongoose');
const envConfig = require('./env_config');

async function connectMongoDB() {
  if (!envConfig.mongodbUrl) {
    throw new Error('MONGODB_URL is not defined in environment configuration.');
  }

  mongoose.connection.on('error', (err) => {
    console.error('MongoDB connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected.');
  });

  const connection = await mongoose.connect(envConfig.mongodbUrl);
  console.log(`MongoDB connected: ${connection.connection.host}/${connection.connection.name}`);
  return connection;
}

module.exports = connectMongoDB;
