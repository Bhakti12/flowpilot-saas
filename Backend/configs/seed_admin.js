const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const envConfig = require('./env_config');
const connectMongoDB = require('./mongodb_connection');
const { User } = require('../models');

async function ensureDefaultAdmin() {
  try {
    const existingAdmin = await User.exists({ role: 'admin' });
    if (existingAdmin) {
      return;
    }

    const email = (process.env.ADMIN_EMAIL || 'admin@flowpilot.com').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
    const name = process.env.ADMIN_NAME || 'FlowPilot Admin';
    const passwordHash = await bcrypt.hash(password, envConfig.bcryptSaltRounds);

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      existingUser.role = 'admin';
      existingUser.isDisabled = false;
      existingUser.passwordHash = passwordHash;
      await existingUser.save();
    } else {
      await User.create({
        name,
        email,
        passwordHash,
        role: 'admin',
        currentPlan: 'business',
      });
    }

    console.log(`Seeded default admin account: ${email}`);
  } catch (error) {
    console.error('Failed to ensure default admin:', error.message);
    throw error;
  }
}

async function seedAdmin() {
  try {
    await connectMongoDB();

    const email = (process.env.ADMIN_EMAIL || 'admin@flowpilot.com').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
    const name = process.env.ADMIN_NAME || 'FlowPilot Admin';
    const passwordHash = await bcrypt.hash(password, envConfig.bcryptSaltRounds);

    const existing = await User.findOne({ email });
    if (existing) {
      existing.role = 'admin';
      existing.isDisabled = false;
      existing.passwordHash = passwordHash;
      await existing.save();
      console.log(`Updated existing admin user: ${email}`);
    } else {
      await User.create({
        name,
        email,
        passwordHash,
        role: 'admin',
        currentPlan: 'business',
      });
      console.log(`Created admin user: ${email}`);
    }
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

if (require.main === module) {
  seedAdmin().catch((error) => {
    console.error('Failed to seed admin:', error.message);
    process.exit(1);
  });
}

module.exports = {
  ensureDefaultAdmin,
  seedAdmin,
};
