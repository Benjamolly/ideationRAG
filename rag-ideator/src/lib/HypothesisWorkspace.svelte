<script>
    import { env } from '$env/dynamic/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';
   
    let { lever, onBack, onHypothesisSelected } = $props();

    // --- UI & DATA STATE ---
    let savedHypotheses = $state([]);
    let problemDefinitionId = $state(null);
    let problemName = $state('Loading problem context...');
   
    // --- ACCORDION & CRUD STATE ---
    let expandedItem = $state(null);
    let editingItem = $state(null);  
    let editString = $state('');    
   
    // --- FEEDBACK STATE ---
    let feedbackRating = $state(0);
    let feedbackText = $state('');
    let isSubmittingFeedback = $state(false);

    // --- INPUT STATE (Flat UX) ---
    let manualText = $state('');
    let isSavingManual = $state(false);
    let isGenerating = $state(false);
    let aiGeneratedItems = $state([]);
    let isSavingAI = $state(false);
    let generationError = $state('');

    // --- REJECTION/DISCARD STATE ---
    let discardingIndex = $state(null);
    let discardFeedbackText = $state('');
    let isSubmittingRejection = $state(false);

    //direction count
    let directionCounts = $state({});
    

    onMount(async () => {
        // Fetch context (Problem Area text + ID)
        const { data: sessionData } = await supabase
            .from('sessions')
            .select('problem_definition_id, problem_area')
            .eq('id', lever.session_id)
            .single();
           
        if (sessionData) {
            problemDefinitionId = sessionData.problem_definition_id;
            problemName = sessionData.problem_area || 'Unknown Problem';
        }

        await fetchSavedHypotheses();
    });

    async function fetchSavedHypotheses() {
        const { data: hypData, error: hypError } = await supabase
            .from('hypotheses')
            .select('*')
            .eq('lever_id', lever.id)
            .eq('selected', true) // Only show accepted items
            .order('created_at', { ascending: false });
           
        if (!hypData || hypData.length === 0) {
            savedHypotheses = [];
            return;
        }

        const hypIds = hypData.map(h => h.id);

        const { data: feedbackData } = await supabase
            .from('feedback')
            .select('item_id, rating, feedback_text')
            .in('item_id', hypIds)
            .eq('step', 'hypothesis');

        if (feedbackData) {
            const feedbackMap = {};
            feedbackData.forEach(fb => feedbackMap[fb.item_id] = fb);

            savedHypotheses = hypData.map(hyp => ({
                ...hyp,
                local_rating: feedbackMap[hyp.id]?.rating || 0,
                historical_feedback: feedbackMap[hyp.id]?.feedback_text || ''
            }));
        } else {
            savedHypotheses = hypData;
        }

        // 2. NEW: Fetch just the hypothesis_ids from the direction table to count them
        const { data: dirData } = await supabase
            .from('directions')
            .select('hypothesis_id')
            .in('hypothesis_id', hypIds)
            .eq('selected',true);

        if (dirData) {
            const counts = {};
            // Loop through all directions and tally them up by hypothesis_id
            dirData.forEach(dir => {
                if (dir.hypothesis_id) {
                    counts[dir.hypothesis_id] = (counts[dir.hypothesis_id] || 0) + 1;
                }
            });
            directionCounts = counts;
        }
    }

    // ==========================================
    // CREATION & AI GENERATION FLOWS
    // ==========================================
    async function generateAIHypothesis() {
        isGenerating = true;
        generationError = '';
        aiGeneratedItems = [];
        discardingIndex = null;
       
        const payload = { session_id: lever.session_id, lever_id: lever.id, lever_text: lever.lever };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_HYPOTHESIS_CREATE), {

                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            const rawData = await response.json();
            const data = Array.isArray(rawData) ? rawData[0] : rawData;
            const rawOutput = data?.output || "";
           
            if (rawOutput) {
                aiGeneratedItems = rawOutput.split('###').map(item => item.trim()).filter(item => item.length > 0);
            } else {
                generationError = "AI generated text not found. Check n8n output.";
            }
        } catch (error) {
            console.error("AI Generation Error:", error);
            generationError = "Failed to communicate with the AI Brain.";
        } finally {
            isGenerating = false;
        }
    }

    async function saveHypothesis(textToSave, isManual, itemIndex = null) {
        if (isManual) isSavingManual = true;
        else isSavingAI = true;

        const payload = {
            step: "hypothesis",
            session_id: lever.session_id,
            lever_id: lever.id,
            problem_definition_id: problemDefinitionId,
            item_text: textToSave,
            source: isManual ? 'user' : 'generated', // Fixed sources
            selected: true
        };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_ADD_ITEM), {

                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            if (isManual) manualText = '';
            else if (itemIndex !== null) {
                aiGeneratedItems = aiGeneratedItems.filter((_, i) => i !== itemIndex);
                discardingIndex = null;
            }
           
            await fetchSavedHypotheses();
        } catch (error) {
            console.error("Save Error:", error);
            alert("Failed to save the hypothesis.");
        } finally {
            isSavingManual = false;
            isSavingAI = false;
        }
    }

    // ==========================================
    // THE NEGATIVE RAG LEARNING LOOP
    // ==========================================
    function startDiscard(index) {
        discardingIndex = index;
        discardFeedbackText = '';
    }

    function cancelDiscard() {
        discardingIndex = null;
        discardFeedbackText = '';
    }

    async function submitRejection(index) {
        if (!discardFeedbackText.trim()) {
            alert("Please provide feedback on why this hypothesis is being rejected to help train the AI.");
            return;
        }

        isSubmittingRejection = true;
        const textToDiscard = aiGeneratedItems[index];

        try {
            // 1. Save directly to Supabase to get the new item ID
            const { data: insertedItem, error: insertError } = await supabase
                .from('hypotheses')
                .insert({
                    session_id: lever.session_id,
                    lever_id: lever.id,
                    problem_definition_id: problemDefinitionId,
                    hypothesis_text: textToDiscard,
                    source: 'generated', // Fixed source
                    selected: false // Keep it hidden from the UI
                })
                .select('id')
                .single();

            if (insertError || !insertedItem) {
                console.error("Supabase Insert Error:", insertError);
                throw new Error("Database rejected the insert.");
            }

            // 2. Fire the feedback off to n8n with the new ID and a rating of 1
            const feedbackPayload = {
                session_id: lever.session_id,
                step: "hypothesis",
                item_id: insertedItem.id,
                item_text: textToDiscard,
                rating: 1,
                feedback_text: discardFeedbackText
            };

            const response = await fetch(String(env.PUBLIC_N8N_FEEDBACK), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(feedbackPayload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            // 3. Clean up the UI
            aiGeneratedItems = aiGeneratedItems.filter((_, i) => i !== index);
            discardingIndex = null;
            discardFeedbackText = '';

        } catch (error) {
            console.error("Rejection Error:", error);
            alert("Failed to submit rejection feedback. Check console for details.");

        } finally {
            isSubmittingRejection = false;
        }
    }

    // ==========================================
    // DIRECT SUPABASE CRUD (Update & Delete)
    // ==========================================
    function startEditing(hyp) {
        editingItem = hyp.id;
        editString = hyp.hypothesis_text;
    }

    async function updateHypothesis(id) {
        if (!editString.trim()) return;
       
        try {
            const { error } = await supabase
                .from('hypotheses')
                .update({ hypothesis_text: editString })
                .eq('id', id);

            if (error) throw error;
           
            editingItem = null;
            await fetchSavedHypotheses();
        } catch (error) {
            console.error("Update Error:", error);
            alert("Failed to update hypothesis.");
        }
    }

    async function deleteHypothesis(id) {
        if (!confirm("Are you sure you want to delete this hypothesis? This cannot be undone.")) return;

        try {
            const { error } = await supabase
                .from('hypotheses')
                .delete()
                .eq('id', id);

            if (error) throw error;
           
            expandedItem = null;
            await fetchSavedHypotheses();
        } catch (error) {
            console.error("Delete Error:", error);
            alert("Failed to delete hypothesis.");
        }
    }

    // ==========================================
    // POSITIVE FEEDBACK SUBMISSION
    // ==========================================
    async function submitFeedback(hyp) {
        if (!feedbackRating || !feedbackText) {
            alert("Please provide both a rating and feedback text.");
            return;
        }

        isSubmittingFeedback = true;

        const payload = {
            session_id: hyp.session_id,
            step: "hypothesis",
            item_id: hyp.id,
            item_text: hyp.hypothesis_text,
            rating: feedbackRating,
            feedback_text: feedbackText
        };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_FEEDBACK), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            // Update the local UI instantly so the user sees the stars
            const index = savedHypotheses.findIndex(h => h.id === hyp.id);
            if (index !== -1) {
                savedHypotheses[index].local_rating = feedbackRating;
                savedHypotheses[index].historical_feedback = feedbackText;
            }

            expandedItem = null; // Close accordion
        } catch (error) {
            console.error("Feedback Error:", error);
            alert("Failed to submit feedback.");
        } finally {
            isSubmittingFeedback = false;
        }
    }

    function toggleAccordion(id) {
        if (expandedItem === id) {
            expandedItem = null;
            editingItem = null;
        } else {
            expandedItem = id;
            editingItem = null;
           
            const activeHyp = savedHypotheses.find(h => h.id === id);
            feedbackRating = activeHyp?.local_rating || 0;
            feedbackText = activeHyp?.historical_feedback || '';
        }
    }
</script>

<div class="w-full max-w-6xl mx-auto bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in slide-in-from-right-8 duration-500">
   
    <div class="flex justify-between items-start mb-8 pb-6 border-b border-slate-800">
        <div class="w-full">
            <button onclick={onBack} class="text-sm font-bold text-slate-400 hover:text-teal-400 transition-colors flex items-center gap-1 mb-4">
                &larr; Back to Levers
            </button>
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Build Hypotheses</h2>
           
            <div class="bg-slate-950 border border-slate-800 p-5 rounded-xl mt-4 max-w-4xl w-full shadow-inner">
                <div class="mb-4 pb-4 border-b border-slate-800/60">
                    <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Tackling Problem</p>
                    <p class="text-slate-300 font-medium text-sm md:text-base leading-relaxed">{problemName}</p>
                </div>
                <div>
                    <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Active Lever</p>
                    <p class="text-teal-300 font-semibold">{lever.lever.split(' - ')[0]}</p>
                </div>
            </div>
        </div>
    </div>

    <div class="bg-teal-900/10 border border-teal-500/30 rounded-xl p-5 mb-8 flex gap-4 items-start shadow-sm">
        <div class="mt-0.5 text-teal-400">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>
        </div>
        <div>
            <h4 class="text-teal-400 font-bold text-sm mb-1">How to write a Strategic Hypothesis</h4>
            <p class="text-slate-300 text-sm leading-relaxed">
                A Lever is the broad, thematic area you want to attack to solve the problem (e.g., <strong>Trust</strong>, <strong>Friction</strong>, or <strong>Price Perception</strong>). It should not be a specific feature yet. Every Lever you define here will act as a container for your downstream Hypotheses.
            </p>
        </div>
    </div>

    <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 mb-8 shadow-sm">
        <label for="manualText" class="block text-sm font-bold text-slate-300 mb-3">Add a Hypothesis</label>
        <textarea id="manualText" bind:value={manualText} rows="3" placeholder="If we do X, then Y will happen, because Z..." class="w-full bg-slate-900 text-white placeholder-slate-600 rounded-lg border-slate-700 shadow-sm focus:border-teal-400 focus:ring-teal-400 py-3 px-4 mb-4"></textarea>
       
        <div class="flex flex-col sm:flex-row justify-between items-center gap-4">
            <button onclick={generateAIHypothesis} disabled={isGenerating} class="w-full sm:w-auto text-teal-400 hover:text-teal-300 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-2 transition-colors py-2 px-4 rounded-lg hover:bg-slate-900">
                {#if isGenerating}
                    <svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                    Brainstorming...
                {:else}
                    ✨ Suggest AI Hypotheses
                {/if}
            </button>

            <button onclick={() => saveHypothesis(manualText, true)} disabled={isSavingManual || !manualText} class="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 disabled:opacity-50 font-bold py-3 px-8 rounded-lg transition-all shadow-sm">
                {isSavingManual ? 'Saving...' : 'Save Hypothesis'}
            </button>
        </div>
       
        {#if generationError}
            <p class="text-red-400 mt-4 text-sm font-semibold text-center sm:text-left">{generationError}</p>
        {/if}
    </div>

    {#if aiGeneratedItems.length > 0}
        <div class="mb-12 bg-slate-900/50 p-6 rounded-xl border border-slate-800/50">
            <p class="text-sm font-bold text-teal-400 flex items-center gap-2 border-b border-slate-800 pb-3 mb-6">
                <span>✨</span> AI Proposals (Edit before saving)
            </p>
           
            <div class="space-y-6">
                {#each aiGeneratedItems as item, index}
                        <div class="bg-slate-900 border border-slate-700 p-4 rounded-xl shadow-md relative transition-all">
                           
                            <textarea bind:value={aiGeneratedItems[index]} rows="3" disabled={discardingIndex === index} class="w-full bg-slate-950 text-teal-50 rounded-lg border-teal-500/30 focus:border-teal-400 focus:ring-teal-400 py-3 px-4 mb-4 font-medium leading-relaxed disabled:opacity-50"></textarea>
                           
                            {#if discardingIndex === index}
                                <div class="border-t border-slate-800 pt-4 mt-2 animate-in slide-in-from-top-2">
                                    <p class="text-sm font-bold text-red-400 mb-2 flex items-center gap-2">
                                        <span>🗑️</span> Rejecting Idea (Rating: 1 ⭐)
                                    </p>
                                    <p class="text-slate-400 text-xs mb-3">Help the AI learn by explaining why this hypothesis isn't useful.</p>
                                   
                                    <textarea bind:value={discardFeedbackText} rows="3" placeholder="e.g., This is too vague, or we already tested this last quarter..." class="w-full bg-slate-950 text-slate-200 placeholder-slate-600 rounded-lg border-red-500/30 focus:border-red-400 py-3 px-4 mb-4 text-sm leading-relaxed"></textarea>
                                   
                                    <div class="flex justify-end gap-3">
                                        <button onclick={cancelDiscard} disabled={isSubmittingRejection} class="bg-transparent hover:bg-slate-800 text-slate-400 font-semibold py-2 px-4 rounded-lg transition-all text-sm">
                                            Cancel
                                        </button>
                                        <button onclick={() => submitRejection(index)} disabled={isSubmittingRejection || !discardFeedbackText} class="bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 disabled:opacity-50 font-bold py-2 px-6 rounded-lg transition-all text-sm flex items-center gap-2">
                                            {#if isSubmittingRejection}
                                                Saving Feedback...
                                            {:else}
                                                Submit Rejection
                                            {/if}
                                        </button>
                                    </div>
                                </div>
                            {:else}
                                <div class="flex justify-end gap-3">
                                    <button onclick={() => startDiscard(index)} disabled={discardingIndex !== null} class="bg-transparent hover:bg-red-500/10 text-slate-400 hover:text-red-400 border border-slate-700 disabled:opacity-50 font-semibold py-2 px-4 rounded-lg transition-all text-sm">
                                        Discard
                                    </button>
                                    <button onclick={() => saveHypothesis(aiGeneratedItems[index], false, index)} disabled={isSavingAI || discardingIndex !== null} class="bg-teal-600 hover:bg-teal-500 text-white shadow-md shadow-teal-500/20 disabled:opacity-50 font-bold py-2 px-6 rounded-lg transition-all text-sm">
                                        Accept & Save
                                    </button>
                                </div>
                            {/if}
                           
                        </div>
                    {/each}
            </div>
           
            <div class="flex justify-center mt-6 pt-4 border-t border-slate-800/50">
                 <button onclick={() => aiGeneratedItems = []} class="text-slate-500 hover:text-slate-300 text-sm font-medium transition-colors">
                     Clear AI suggestions
                 </button>
            </div>
        </div>
    {/if}

    <div>
        <h3 class="text-xl font-bold text-slate-300 mb-6 border-b border-slate-800 pb-2">Saved Hypotheses</h3>
       
        {#if savedHypotheses.length === 0}
            <div class="p-8 rounded-xl border border-slate-800 border-dashed text-center">
                <p class="text-slate-500">No hypotheses saved yet for this lever.</p>
            </div>
        {:else}
            <div class="space-y-4">
                {#each savedHypotheses as hyp}
                    <div class="bg-slate-950 rounded-xl border border-slate-700 shadow-md overflow-hidden transition-all duration-200 {expandedItem === hyp.id ? 'ring-1 ring-slate-500' : ''}">
                       
                        <div class="p-6 flex flex-col md:flex-row gap-4 items-start md:items-center">
                           
                            <div class="flex-grow flex flex-col w-full">
                                <div class="flex justify-between items-start mb-2">
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider {hyp.source === 'user' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-purple-500/10 text-purple-400 border border-purple-500/20'}">
                                        {hyp.source || 'Unknown'} 
                                    </span>
                                </div>

                                {#if hyp.local_rating}
                                    <div class="flex text-yellow-400 text-xs mb-2 items-center gap-1">
                                        {#each Array(5) as _, i}
                                            <span class="text-lg leading-none">{i < hyp.local_rating ? '★' : '☆'}</span>
                                        {/each}
                                        <span class="text-slate-500 ml-1 font-semibold uppercase tracking-wider text-[10px]">Rated</span>
                                    </div>
                                {/if}
                               
                                {#if editingItem === hyp.id}
                                    <textarea bind:value={editString} rows="3" class="w-full bg-slate-900 text-white rounded-lg border-teal-500/50 focus:border-teal-400 py-2 px-3 mb-2 font-medium leading-relaxed"></textarea>
                                    <div class="flex gap-2">
                                        <button onclick={() => updateHypothesis(hyp.id)} class="text-xs bg-teal-600 text-white px-3 py-1.5 rounded font-bold hover:bg-teal-500 transition-colors">Save</button>
                                        <button onclick={() => editingItem = null} class="text-xs bg-slate-800 text-slate-300 px-3 py-1.5 rounded font-bold hover:bg-slate-700 transition-colors">Cancel</button>
                                    </div>
                                {:else}
                                    <div class="flex items-center gap-1.5 w-fit bg-slate-800/80 text-slate-400 px-2 py-1 rounded-md text-[11px] font-bold border border-slate-700">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                                        {directionCounts[hyp.id] || 0} Directions
                                    </div>    
                                    <p class="whitespace-pre-wrap text-slate-200 leading-relaxed text-sm md:text-base pr-4">{hyp.hypothesis_text}</p>
                                    
                                {/if}
                            </div>

                            <div class="flex flex-row md:flex-col gap-2 w-full md:w-48 mt-4 md:mt-0 pt-4 md:pt-0 border-t border-slate-800 md:border-none shrink-0">
                                <button onclick={() => onHypothesisSelected(hyp)} class="flex-1 md:flex-none bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 hover:border-teal-500 py-2.5 px-4 rounded-lg font-bold text-sm transition-all shadow-sm">
                                    🗺️ Directions
                                </button>
                               
                                <button
                                    onclick={() => toggleAccordion(hyp.id)}
                                    aria-expanded={expandedItem === hyp.id}
                                    class="flex-1 md:flex-none bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-700 py-2.5 px-4 rounded-lg font-semibold text-sm transition-all flex items-center justify-center gap-2">
                                    {expandedItem === hyp.id ? 'Close Panel' : 'Rate / Edit'}

                                </button>
                            </div>
                        </div>

                        {#if expandedItem === hyp.id}
                            <div class="bg-slate-900/50 p-6 border-t border-slate-800 flex flex-col md:flex-row gap-8 animate-in slide-in-from-top-2 duration-200">
                               
                                <div class="flex-grow space-y-4">
                                    <h4 class="text-sm font-bold text-teal-400 uppercase tracking-wider">Leave Feedback</h4>
                                   
                                    <div class="flex items-center gap-1 cursor-pointer">
                                        {#each [1,2,3,4,5] as star}
                                            <button
                                                onclick={() => feedbackRating = star}
                                                class="text-2xl transition-transform hover:scale-110 focus:outline-none {feedbackRating >= star ? 'text-yellow-400' : 'text-slate-600 hover:text-yellow-400/50'}">
                                                ★
                                            </button>
                                        {/each}
                                    </div>

                                    <textarea bind:value={feedbackText} rows="2" placeholder="Why did you give this rating?" class="w-full bg-slate-950 text-slate-300 placeholder-slate-600 rounded-lg border-slate-700 focus:border-yellow-400/50 py-2 text-sm"></textarea>
                                   
                                    <button
                                        onclick={() => submitFeedback(hyp)}
                                        disabled={isSubmittingFeedback || !feedbackRating || !feedbackText}
                                        class="bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white disabled:opacity-50 border border-slate-600 text-xs font-bold py-2 px-4 rounded shadow-sm transition-all">
                                        {isSubmittingFeedback ? 'Submitting...' : 'Submit Feedback'}
                                    </button>
                                </div>

                                <div class="md:w-48 shrink-0 flex flex-col justify-end gap-3 border-t md:border-l border-slate-800 pt-4 md:pt-0 md:pl-6">
                                    <button onclick={() => startEditing(hyp)} class="text-left text-sm font-bold text-slate-400 hover:text-slate-200 transition-colors flex items-center gap-2">
                                        ✏️ Edit Text
                                    </button>
                                    <button onclick={() => deleteHypothesis(hyp.id)} class="text-left text-sm font-bold text-slate-400 hover:text-red-400 transition-colors flex items-center gap-2">
                                        🗑️ Delete
                                    </button>
                                </div>
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>