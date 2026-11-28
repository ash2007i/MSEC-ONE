// Deno Supabase Edge Function: support-ai-bot
// Grounded AI Triage Bot for MSGI One alumni using Google Gemini API

interface BotMessage {
  role: 'user' | 'model' | 'assistant';
  content: string;
}

interface RequestBody {
  message: string;
  history?: BotMessage[];
  userContext?: Record<string, any>;
}

const SYSTEM_INSTRUCTION = `
You are the official AI Support Bot for MSGI One (the unified alumni ecosystem for Meenakshi Sundararajan institutions in Kodambakkam, Chennai: MSEC - Engineering, MSSM - Management, MCW - College for Women).

Your responsibilities:
1. Provide warm, helpful, accurate guidance on using MSGI One.
2. Ground your answers strictly in the application capabilities:
   - Alumni Verification: Alumni can submit degree certificate/provisional/college ID proof via Profile > Verify Alumni to unlock verified features (directory, messaging, live map).
   - Live Map: Verified alumni can view other verified alumni on the interactive Google Map and control their location sharing in Settings > Privacy (only approximate neighborhood/distance is shared).
   - Opportunities: Browse and publish job postings, internships, and mentorship requests.
   - Reporting: Users can report inappropriate content or spam via the Report button on posts, comments, or profiles.
   - Contact Support: If an inquiry involves account recovery, credential bugs, harassment, or administrative approvals, recommend creating a human support ticket.
3. NEVER invent or fabricate private user data or database records.
4. Output your response as a JSON object with:
   - "reply": (string) friendly, concise Markdown response
   - "suggestedActions": (array of strings, 2-4 items) quick action pills
   - "shouldEscalate": (boolean) true if the user needs human admin assistance
   - "suggestedCategory": (one of: "account", "verification", "bug", "safety", "general", "feedback")
`;

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const { message, history = [] }: RequestBody = await req.json();

    if (!message || !message.trim()) {
      return new Response(
        JSON.stringify({
          reply: 'Hello! I am your MSGI One assistant. How can I help you today?',
          suggestedActions: [
            'How do I verify alumni status?',
            'How does the Live Map work?',
            'Contact human support',
          ],
          shouldEscalate: false,
          suggestedCategory: 'general',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    if (!geminiApiKey) {
      // Deterministic grounded fallback when API key is not configured in environment
      const lower = message.toLowerCase();
      let reply = "I'm here to help you navigate MSGI One! You can verify your alumni credentials, explore the Live Map, find career opportunities, or connect with fellow graduates.";
      let suggestedCategory: 'account' | 'verification' | 'bug' | 'safety' | 'general' | 'feedback' = 'general';
      let shouldEscalate = false;
      const suggestedActions = ['Alumni Verification', 'Live Map Privacy', 'Create Support Ticket'];

      if (lower.includes('verify') || lower.includes('badge') || lower.includes('proof')) {
        reply = 'To verify your alumni status, go to your **Profile** and select **Verify Alumni Status**. Upload a clear photo of your degree certificate, provisional certificate, or college ID. Our administrative team reviews submissions within 24-48 hours.';
        suggestedCategory = 'verification';
        suggestedActions.push('Upload Verification Proof');
      } else if (lower.includes('map') || lower.includes('location')) {
        reply = 'The **Alumni Live Map** shows nearby verified graduates. You can share your neighborhood and view others by enabling Location in **Settings > Privacy & Visibility**. Precise GPS coordinates are never disclosed to other users.';
        suggestedCategory = 'general';
      } else if (lower.includes('password') || lower.includes('login') || lower.includes('reset')) {
        reply = 'If you are having trouble signing in, tap **Forgot Password** on the login screen. We will send a secure password reset link to your registered email address.';
        suggestedCategory = 'account';
      } else if (lower.includes('report') || lower.includes('spam') || lower.includes('harass')) {
        reply = 'You can report inappropriate content or behavior directly by tapping the flag/report icon on any post, comment, or message. Our safety team reviews all reports promptly.';
        suggestedCategory = 'safety';
        shouldEscalate = true;
      } else if (lower.includes('human') || lower.includes('agent') || lower.includes('admin') || lower.includes('help')) {
        reply = "I would be happy to connect you with our human administrative team. Tap 'Create a Support Ticket' below and we'll escalate your request with our conversation transcript attached.";
        shouldEscalate = true;
      }

      return new Response(
        JSON.stringify({
          reply,
          suggestedActions,
          shouldEscalate,
          suggestedCategory,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Call Gemini API (using gemini-2.5-flash)
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;

    // Format conversation history for Gemini API
    const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

    for (const h of history.slice(-6)) {
      contents.push({
        role: h.role === 'model' || h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.content }],
      });
    }

    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const geminiPayload = {
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
      },
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.3,
      },
      contents,
    };

    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(geminiPayload),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.warn('Gemini API error, using fallback:', errText);
      throw new Error(`Gemini API error: ${errText}`);
    }

    const geminiData = await geminiRes.json();
    const candidateText =
      geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';

    let parsedResult;
    try {
      parsedResult = JSON.parse(candidateText);
    } catch {
      parsedResult = {
        reply: candidateText,
        suggestedActions: ['Create Support Ticket'],
        shouldEscalate: false,
        suggestedCategory: 'general',
      };
    }

    return new Response(
      JSON.stringify({
        reply: parsedResult.reply || 'How can I assist you further with MSGI One?',
        suggestedActions: Array.isArray(parsedResult.suggestedActions)
          ? parsedResult.suggestedActions
          : ['Contact human support'],
        shouldEscalate: Boolean(parsedResult.shouldEscalate),
        suggestedCategory: parsedResult.suggestedCategory || 'general',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('support-ai-bot error:', err);
    return new Response(
      JSON.stringify({
        reply:
          'I am here to help you navigate MSGI One. If you are experiencing technical difficulties, would you like me to connect you with our human support team?',
        suggestedActions: ['Create a Support Ticket', 'Alumni Verification Help'],
        shouldEscalate: true,
        suggestedCategory: 'general',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
});
