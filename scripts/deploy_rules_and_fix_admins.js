const fs = require('fs');
const path = require('path');
const https = require('https');
const admin = require('./node_modules/firebase-admin');
const { GoogleAuth } = require('./node_modules/google-auth-library');

const saPath = path.join(__dirname, 'new-service-account.json');
const sa = require(saPath);

admin.initializeApp({
  credential: admin.credential.cert(sa)
});
const db = admin.firestore();

async function main() {
  console.log('--- STEP 1: FIXING ADMIN USERS IN FIRESTORE ---');
  
  // 1. DodV9hLDsne6zBsI5rN66mv58RC3 (admin@vishalgold.com)
  const adminUid = 'DodV9hLDsne6zBsI5rN66mv58RC3';
  await db.collection('admins').doc(adminUid).set({
    email: 'admin@vishalgold.com',
    full_name: 'Vishal Gold Admin',
    is_active: true,
    role: 'super',
    secondary_email: 'rushabh.makim123@gmail.com',
    whatsapp_number: '9726383880',
    updated_at: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });
  console.log(`[OK] Created/Updated /admins/${adminUid}`);

  await db.collection('users').doc(adminUid).set({
    role: 'admin',
    isAdmin: true,
    userType: 'admin'
  }, { merge: true });
  console.log(`[OK] Updated /users/${adminUid} with role: admin`);

  // Also ensure phone admin UIDs
  const phoneAdminUids = ['9tkkBzyqbaPrJwMQNEPsKMre94a2', 'lOUrCmqZbbcairpYLxuQlFMog2J3'];
  for (const uid of phoneAdminUids) {
    await db.collection('admins').doc(uid).set({
      is_active: true,
      role: 'super',
      email: 'admin@vishalgold.com',
      full_name: 'Vishal Gold Admin',
      updated_at: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    await db.collection('users').doc(uid).set({
      role: 'admin',
      isAdmin: true,
      userType: 'admin'
    }, { merge: true });
    console.log(`[OK] Created/Updated admin mapping for UID ${uid}`);
  }

  console.log('\n--- STEP 2: DEPLOYING FIRESTORE SECURITY RULES ---');
  const rulesPath = path.join(__dirname, '..', 'firestore.rules');
  const rulesContent = fs.readFileSync(rulesPath, 'utf8');

  const auth = new GoogleAuth({
    keyFile: saPath,
    scopes: ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/firebase']
  });
  const client = await auth.getClient();
  const token = await client.getAccessToken();

  // Create ruleset
  const createRulesetPromise = () => new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      source: {
        files: [{ name: 'firestore.rules', content: rulesContent }]
      }
    });

    const req = https.request({
      hostname: 'firebaserules.googleapis.com',
      path: '/v1/projects/vishal-jewelers/rulesets',
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(JSON.parse(body));
        } else {
          reject(new Error(`Failed to create ruleset (HTTP ${res.statusCode}): ${body}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });

  const ruleset = await createRulesetPromise();
  console.log('[OK] Created ruleset:', ruleset.name);

  // Release ruleset to cloud.firestore
  const releaseRulesetPromise = (rulesetName) => new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      release: {
        name: 'projects/vishal-jewelers/releases/cloud.firestore',
        rulesetName: rulesetName
      }
    });

    const req = https.request({
      hostname: 'firebaserules.googleapis.com',
      path: '/v1/projects/vishal-jewelers/releases/cloud.firestore',
      method: 'PATCH',
      headers: {
        'Authorization': 'Bearer ' + token.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(JSON.parse(body));
        } else {
          reject(new Error(`Failed to release ruleset (HTTP ${res.statusCode}): ${body}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });

  const release = await releaseRulesetPromise(ruleset.name);
  console.log('[SUCCESS] Released Firestore security rules:', release.name);
  console.log('All changes applied successfully!');
}

main().catch(err => {
  console.error('[ERROR]', err);
  process.exit(1);
});
