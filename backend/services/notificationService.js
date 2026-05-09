import admin from 'firebase-admin';
import { DeviceToken } from '../models/DeviceToken.js';
import { isDatabaseConnected } from './db.js';

let initialized = false;
const memoryTokens = new Map();

function getFirebaseApp() {
  if (initialized) return admin.app();

  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
  if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
    const error = new Error('Firebase Admin credentials are not configured');
    error.status = 501;
    throw error;
  }

  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: FIREBASE_PROJECT_ID,
      clientEmail: FIREBASE_CLIENT_EMAIL,
      privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
    })
  });
  initialized = true;
  return admin.app();
}

export async function registerDeviceToken({ siteUrl, token, platform = 'unknown' }) {
  if (isDatabaseConnected()) {
    await DeviceToken.findOneAndUpdate(
      { token },
      { siteUrl, token, platform },
      { upsert: true, new: true }
    );
  } else {
    memoryTokens.set(token, { siteUrl, token, platform });
  }

  return { registered: true };
}

export async function sendNotification({ siteUrl, title, body, data = {} }) {
  getFirebaseApp();
  const records = isDatabaseConnected()
    ? await DeviceToken.find({ siteUrl })
    : [...memoryTokens.values()].filter((record) => record.siteUrl === siteUrl);

  const tokens = records.map((record) => record.token);
  if (!tokens.length) {
    return { sent: 0, failed: 0, message: 'No registered device tokens for this site' };
  }

  const response = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)]))
  });

  return { sent: response.successCount, failed: response.failureCount };
}

