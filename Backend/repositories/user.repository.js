const { User } = require('../models');

async function findByEmail(email, { includePassword = false, includePasswordHistory = false } = {}) {
  try {
    const query = User.findOne({ email: email.toLowerCase().trim() });
    const selections = [];
    if (includePassword) selections.push('+passwordHash');
    if (includePasswordHistory) selections.push('+passwordHistory');
    if (selections.length > 0) {
      query.select(selections.join(' '));
    }
    return await query;
  } catch (error) {
    console.error('userRepository.findByEmail failed:', error.message);
    throw error;
  }
}

async function findById(id, { includePassword = false, includePasswordHistory = false } = {}) {
  try {
    const query = User.findById(id);
    const selections = [];
    if (includePassword) selections.push('+passwordHash');
    if (includePasswordHistory) selections.push('+passwordHistory');
    if (selections.length > 0) {
      query.select(selections.join(' '));
    }
    return await query;
  } catch (error) {
    console.error('userRepository.findById failed:', error.message);
    throw error;
  }
}

async function createUser({ name, email, passwordHash, role = 'user' }) {
  try {
    return await User.create({
      name,
      email,
      passwordHash,
      passwordHistory: [passwordHash],
      role,
    });
  } catch (error) {
    console.error('userRepository.createUser failed:', error.message);
    throw error;
  }
}

async function updatePasswordById(userId, passwordHash) {
  try {
    return await User.findByIdAndUpdate(
      userId,
      {
        $set: { passwordHash },
        $push: {
          passwordHistory: {
            $each: [passwordHash],
            $slice: -5,
          },
        },
      },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('userRepository.updatePasswordById failed:', error.message);
    throw error;
  }
}

async function updateStatusById(userId, isDisabled) {
  try {
    return await User.findByIdAndUpdate(
      userId,
      { $set: { isDisabled } },
      { returnDocument: 'after' }
    );
  } catch (error) {
    console.error('userRepository.updateStatusById failed:', error.message);
    throw error;
  }
}

async function listUsers({ search = '', role, isDisabled, page = 1, limit = 20 } = {}) {
  try {
    const filter = {};

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }

    if (role) {
      filter.role = role;
    }

    if (typeof isDisabled === 'boolean') {
      filter.isDisabled = isDisabled;
    }

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(filter),
    ]);

    return { users, total, page, limit };
  } catch (error) {
    console.error('userRepository.listUsers failed:', error.message);
    throw error;
  }
}

module.exports = {
  findByEmail,
  findById,
  createUser,
  updatePasswordById,
  updateStatusById,
  listUsers,
};
