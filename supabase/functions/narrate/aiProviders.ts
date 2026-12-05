const { response: aiResponse, providerError, providerStatus } = await callAI(
      activeKey.provider,
      activeKey.api_key,
      activeKey.base_url,
      systemPrompt,
      conversationMessages,
      effectiveReq.aiModel,
      req.signal,
      flashTuning?.reasoningEffort,
    );

    if (providerError) {
      console.error("AI provider error:", providerError);
      const safeStatus =
        providerStatus && [401, 402, 403, 408, 429, 500, 502, 503, 504].includes(providerStatus)
          ? providerStatus
          : 502;
      return new Response(
        JSON.stringify({ error: providerError }),
        { status: safeStatus, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }