import os
import requests
import json
import re

env_path = '.env.local'
if not os.path.exists(env_path):
    print("No .env.local found")
    exit(1)

with open(env_path, 'r') as f:
    text = f.read()
    match = re.search(r'LOCAL_DEV_LOGIN_PASSWORD_MAP\s*=\s*(\{.*?\})', text, re.DOTALL)
    if not match:
        print("MAP not found")
        exit(1)
    try:
        creds = json.loads(match.group(1))
    except Exception as e:
        print(f"Failed to parse JSON: {e}")
        exit(1)

for email, password in creds.items():
    session = requests.Session()
    login_resp = session.post('http://localhost:3000/api/auth/login', json={'email': email, 'password': password})
    if login_resp.status_code == 200:
        session_resp = session.get('http://localhost:3000/api/auth/session')
        if session_resp.status_code == 200:
            data = session_resp.json()
            profile = data.get('workerProfile')
            if profile in ['Supervisor', 'Waiter']:
                print(f"{email}:{password} - {profile}")
