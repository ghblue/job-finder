import { GoogleGenAI } from '@google/genai';
const ai = new GoogleGenAI({ apiKey: 'fake-key' });
const chat = ai.chats.create({ model: 'gemini-2.5-pro' });
async function run() {
  try {
    const payload = [{ functionResponse: { name: 'test', response: { ok: true } } }];
    await chat.sendMessage({ message: payload });
    console.log('Success with { message: [...] }');
  } catch(e) {
    if (e.message.includes('API key not valid')) {
      console.log('Success with { message: [...] } (Invalid API KEY means it passed validation)');
    } else {
      console.log('Error with { message: [...] }:', e.message);
    }
  }

  try {
    const payload2 = { role: 'user', parts: [{ functionResponse: { name: 'test', response: { ok: true } } }] };
    await chat.sendMessage({ message: [payload2] });
    console.log('Success with { message: [Content] }');
  } catch(e) {
    if (e.message.includes('API key not valid')) {
      console.log('Success with { message: [Content] } (Invalid API KEY)');
    } else {
      console.log('Error with { message: [Content] }:', e.message);
    }
  }
}
run();
