
AI ENGLISH SPEAKING TUTOR – INSTALLATION GUIDE
=============================================

1. REQUIREMENTS
---------------
- Node.js >= 18
- npm (comes with Node.js)
- Git
- Google Chrome (required for Speech Recognition)

Check versions:
node -v
npm -v
git --version


2. CLONE SOURCE CODE
-------------------
git clone https://github.com/Edocodewebsite/english-tutor-app.git
cd english-tutor-app

Project structure:
- backend/   : Node.js + Express + AI API
- frontend/  : React application


3. BACKEND SETUP
----------------

3.1 Go to backend folder
cd backend

3.2 Install dependencies
npm install

3.3 Create environment file (.env)
Create file: backend/.env

Content:
DEEPSEEK_API_KEY=YOUR_DEEPSEEK_API_KEY
PORT=8787

NOTE:
- Do NOT upload .env to GitHub
- API key is required for AI to work

3.4 Start backend server
node server.js

If successful:
Backend running on http://localhost:8787

Test backend:
Open browser:
http://localhost:8787/health
Expected result:
{ "ok": true }


4. FRONTEND SETUP
-----------------

4.1 Open new terminal, go to frontend
cd frontend

4.2 Install dependencies
npm install

4.3 Start frontend
npm start

Open browser:
http://localhost:3000


5. HOW TO USE THE APP
--------------------

5.1 Single Mode (Manual)
- Click "Start Mic"
- Speak English → text appears in textarea
- Edit text if needed
- Click "Send to AI"
- AI will:
  + Correct sentence
  + Give feedback
  + Ask follow-up questions

5.2 Auto Mode
- Enable "Auto mode"
- Speak English
- Pause ~1 second
- Sentence is sent automatically to AI
- No need to click Send

5.3 Vocabulary Learning
- Hover on a word → meaning + IPA
- Click on a word → pronunciation
- Use "Quick Vocab" to lookup manually


6. TECHNOLOGIES USED
--------------------
- Frontend: React
- Backend: Node.js + Express
- AI: DeepSeek API (OpenAI-compatible)
- Speech To Text (STT): Web Speech API
- Text To Speech (TTS): SpeechSynthesis API
- HTTP Communication: Axios


7. COMMON ERRORS
----------------
- Mic not working:
  Use Google Chrome and allow microphone permission

- AI not responding:
  Check backend is running
  Check DEEPSEEK_API_KEY in .env

- Auto mode not sending:
  Ensure:
  + Auto mode is enabled
  + Pause >= 1 second
  + App is not loading


8. SUMMARY (FOR REPORT)
-----------------------
The application consists of a React frontend and a Node.js backend.
The backend connects to an AI model via API.
The frontend uses browser speech APIs to support speaking and listening.
Users can practice English speaking, receive corrections, and learn vocabulary
through continuous AI conversation.

END OF FILE
