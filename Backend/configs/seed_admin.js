const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const envConfig = require('./env_config');
const connectMongoDB = require('./mongodb_connection');
const { User } = require('../models');

async function ensureDefaultAdmin() {
  try {
    const existingAdmin = await User.exists({ role: 'admin' });
    if (!existingAdmin) {
      const email = (process.env.ADMIN_EMAIL || 'admin@flowpilot.com').trim().toLowerCase();
      const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
      const name = process.env.ADMIN_NAME || 'FlowPilot Admin';
      const passwordHash = await bcrypt.hash(password, envConfig.bcryptSaltRounds);

      const existingUser = await User.findOne({ email });
      if (existingUser) {
        existingUser.role = 'admin';
        existingUser.isDisabled = false;
        existingUser.passwordHash = passwordHash;
        existingUser.passwordHistory = [passwordHash];
        await existingUser.save();
      } else {
        await User.create({
          name,
          email,
          passwordHash,
          passwordHistory: [passwordHash],
          role: 'admin',
          currentPlan: 'business',
        });
      }

      console.log(`Seeded default admin account: ${email}`);
    }

    const demoEmail = (process.env.DEMO_USER_EMAIL || 'testuser@flowpilot.com').trim().toLowerCase();
    const existingDemoUser = await User.exists({ email: demoEmail });
    if (!existingDemoUser) {
      const demoPassword = process.env.DEMO_USER_PASSWORD || 'FlowPilot@1234';
      const demoPasswordHash = await bcrypt.hash(demoPassword, envConfig.bcryptSaltRounds);

      await User.create({
        name: 'FlowPilot Test User',
        email: demoEmail,
        passwordHash: demoPasswordHash,
        passwordHistory: [demoPasswordHash],
        role: 'user',
        currentPlan: 'free',
      });

      console.log(`Seeded default test user account: ${demoEmail}`);
    }
  } catch (error) {
    console.error('Failed to ensure default accounts:', error.message);
    throw error;
  }
}

async function seedAdmin() {
  try {
    await connectMongoDB();
    await ensureDefaultAdmin();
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
