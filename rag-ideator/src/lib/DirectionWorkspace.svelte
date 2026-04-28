<script>
    import { env } from '$env/dynamic/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';
   
    let { hypothesis, lever, onBack, onDirectionSelected } = $props();

    let savedDirections = $state([]);
    let problemName = $state('Loading problem context...');
   
    let expandedItem = $state(null);
    let editingItem = $state(null);  
    let editString = $state('');    
   
    let feedbackRating = $state(0);
    let feedbackText = $state('');
    let isSubmittingFeedback = $state(false);

    let manualText = $state('');
    let isSavingManual = $state(false);
    let isGenerating = $state(false);
    let aiGeneratedItems = $state([]);
    let isSavingAI = $state(false);
    let generationError = $state('');

    // --- REJECTION STATE (With Lock Box) ---
    let discardingIndex = $state(null);
    let discardingText = $state(''); // Lock box to hold text safely
    let discardFeedbackText = $state('');
    let isSubmittingRejection = $state(false);

     //idea count
    let ideaCounts = $state({});

    onMount(async () => {
        const { data: sessionData } = await supabase
            .from('sessions')
            .select('problem_area')
            .eq('id', hypothesis.session_id)
            .single();
           
        if (sessionData) {
            problemName = sessionData.problem_area || 'Unknown Problem';
        }

        await fetchSavedDirections();
    });

    async function fetchSavedDirections() {
        const { data: dirData } = await supabase
            .from('directions')
            .select('*')
            .eq('hypothesis_id', hypothesis.id)
            .eq('selected', true)
            .order('created_at', { ascending: false });
           
        if (!dirData || dirData.length === 0) {
            savedDirections = [];
            return;
        }

        const dirIds = dirData.map(d => d.id);

        const { data: feedbackData } = await supabase
            .from('feedback')
            .select('item_id, rating, feedback_text')
            .in('item_id', dirIds)
            .eq('step', 'direction');

        if (feedbackData) {
            const feedbackMap = {};
            feedbackData.forEach(fb => feedbackMap[fb.item_id] = fb);

            savedDirections = dirData.map(dir => ({
                ...dir,
                local_rating: feedbackMap[dir.id]?.rating || 0,
                historical_feedback: feedbackMap[dir.id]?.feedback_text || ''
            }));
        } else {
            savedDirections = dirData;
        }
        // 2. NEW: Fetch just the direction_ids from the ideas table to count them
        const { data: ideaData } = await supabase
            .from('ideas')
            .select('direction_id')
            .in('direction_id', dirIds)
            .eq('selected',true);

        if (ideaData) {
            const counts = {};
            // Loop through all directions and tally them up by hypothesis_id
            ideaData.forEach(idea => {
                if (idea.direction_id) {
                    counts[idea.direction_id] = (counts[idea.direction_id] || 0) + 1;
                }
            });
            ideaCounts = counts;
        }
    }

    async function generateAIDirections() {
        isGenerating = true;
        generationError = '';
        aiGeneratedItems = [];
        cancelDiscard();
       
        const payload = {
            session_id: hypothesis.session_id,
            hypothesis_id: hypothesis.id,
            hypothesis_text: hypothesis.hypothesis_text,
            lever_id: lever.id,
            lever_text: lever.lever
        };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_DIRECTION_GENERATE), {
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
                generationError = "AI generated text not found.";
            }
        } catch (error) {
            console.error("AI Generation Error:", error);
            generationError = "Failed to communicate with the AI Brain.";
        } finally {
            isGenerating = false;
        }
    }

    async function saveDirection(textToSave, isManual, itemIndex = null) {
        if (isManual) isSavingManual = true;
        else isSavingAI = true;

        // Note: We map to "item_text" here because your universal N8N workflow expects that key
        const payload = {
            step: "direction",
            session_id: hypothesis.session_id,
            lever_id: lever.id,
            hypothesis_id: hypothesis.id,
            item_text: textToSave,
            source: isManual ? 'user' : 'generated',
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
                cancelDiscard();
            }
           
            await fetchSavedDirections();
        } catch (error) {
            console.error("Save Error:", error);
            alert("Failed to save the direction.");
        } finally {
            isSavingManual = false;
            isSavingAI = false;
        }
    }

    function startDiscard(index) {
        discardingIndex = index;
        discardingText = aiGeneratedItems[index]; // Capture the text in the lock box
        discardFeedbackText = '';
    }

    function cancelDiscard() {
        discardingIndex = null;
        discardingText = '';
        discardFeedbackText = '';
    }

    async function submitRejection(index) {
        if (!discardFeedbackText.trim()) return alert("Please provide feedback.");

        isSubmittingRejection = true;
        const textToDiscard = discardingText; // Pull from lock box to prevent empty string

        try {
            // Direct insert into Supabase (No problem_definition_id here)
            const { data: insertedItem, error: insertError } = await supabase
                .from('directions')
                .insert({
                    session_id: hypothesis.session_id,
                    lever_id: lever.id,
                    hypothesis_id: hypothesis.id,
                    title: textToDiscard, // Using correct column name "title"
                    source: 'generated',
                    selected: false
                })
                .select('id')
                .single();

            if (insertError || !insertedItem) throw new Error("Database rejected the insert.");

            const feedbackPayload = {
                session_id: hypothesis.session_id,
                step: "direction",
                item_id: insertedItem.id,
                item_text: textToDiscard,
                rating: 1,
                feedback_text: discardFeedbackText
            };

            await fetch(String(env.PUBLIC_N8N_FEEDBACK), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(feedbackPayload)
            });

            aiGeneratedItems = aiGeneratedItems.filter((_, i) => i !== index);
            cancelDiscard();
        } catch (error) {
            console.error("Rejection Error:", error);
            alert("Failed to submit rejection feedback.");
        } finally {
            isSubmittingRejection = false;
        }
    }

    function startEditing(dir) {
        editingItem = dir.id;
        editString = dir.title; // Using correct column name "title"
    }

    async function updateDirection(id) {
        if (!editString.trim()) return;
        try {
            await supabase.from('directions').update({ title: editString }).eq('id', id); // Using correct column name "title"
            editingItem = null;
            await fetchSavedDirections();
        } catch (error) {
            console.error("Update Error:", error);
        }
    }

    async function deleteDirection(id) {
        if (!confirm("Delete this direction?")) return;
        try {
            await supabase.from('directions').delete().eq('id', id);
            expandedItem = null;
            await fetchSavedDirections();
        } catch (error) {
            console.error("Delete Error:", error);
        }
    }

    async function submitFeedback(dir) {
        if (!feedbackRating || !feedbackText) return alert("Provide rating and feedback.");

        isSubmittingFeedback = true;
        const payload = {
            session_id: dir.session_id,
            step: "direction",
            item_id: dir.id,
            item_text: dir.title, // Using correct column name "title"
            rating: feedbackRating,
            feedback_text: feedbackText
        };

        try {
            await fetch(String(env.PUBLIC_N8N_FEEDBACK), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const index = savedDirections.findIndex(d => d.id === dir.id);
            if (index !== -1) {
                savedDirections[index].local_rating = feedbackRating;
                savedDirections[index].historical_feedback = feedbackText;
            }
            expandedItem = null;
        } catch (error) {
            console.error("Feedback Error:", error);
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
            const activeDir = savedDirections.find(d => d.id === id);
            feedbackRating = activeDir?.local_rating || 0;
            feedbackText = activeDir?.historical_feedback || '';
        }
    }
</script>

<div class="w-full max-w-6xl mx-auto bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in slide-in-from-right-8 duration-500">
   
    <div class="flex justify-between items-start mb-8 pb-6 border-b border-slate-800">
        <div class="w-full">
            <button onclick={onBack} class="text-sm font-bold text-slate-400 hover:text-teal-400 transition-colors flex items-center gap-1 mb-4">
                &larr; Back to Hypotheses
            </button>
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Build Experiment Directions</h2>
           
            <div class="bg-slate-950 border border-slate-800 p-5 rounded-xl mt-4 max-w-4xl w-full shadow-inner">
                <div class="mb-4 pb-4 border-b border-slate-800/60 flex flex-col md:flex-row gap-4">
                    <div class="flex-1">
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Problem Area</p>
                        <p class="text-slate-300 font-medium text-sm">{problemName}</p>
                    </div>
                    <div class="flex-1 border-t md:border-t-0 md:border-l border-slate-800/60 pt-4 md:pt-0 md:pl-4">
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Lever</p>
                        <p class="text-slate-300 font-medium text-sm">{lever.lever.split(' - ')[0]}</p>
                    </div>
                </div>
                <div>
                    <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Target Hypothesis</p>
                    <p class="text-teal-300 font-semibold">{hypothesis.hypothesis_text}</p>
                </div>
            </div>
        </div>
    </div>

    <div class="bg-teal-900/10 border border-teal-500/30 rounded-xl p-5 mb-8 flex gap-4 items-start shadow-sm">
        <div class="mt-0.5 text-teal-400">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>
        </div>
        <div>
            <h4 class="text-teal-400 font-bold text-sm mb-1">How to write a Strategic Direction</h4>
            <p class="text-slate-300 text-sm leading-relaxed">
                A Lever is the broad, thematic area you want to attack to solve the problem (e.g., <strong>Trust</strong>, <strong>Friction</strong>, or <strong>Price Perception</strong>). It should not be a specific feature yet. Every Lever you define here will act as a container for your downstream Hypotheses.
            </p>
        </div>
    </div>

    <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 mb-8 shadow-sm">
        <label for="manualText" class="block text-sm font-bold text-slate-300 mb-3">Add a Direction</label>
        <textarea id="manualText" bind:value={manualText} rows="3" placeholder="e.g., Let's test a banner on the checkout page..." class="w-full bg-slate-900 text-white placeholder-slate-600 rounded-lg border-slate-700 shadow-sm focus:border-teal-400 py-3 px-4 mb-4"></textarea>
       
        <div class="flex flex-col sm:flex-row justify-between items-center gap-4">
            <button onclick={generateAIDirections} disabled={isGenerating} class="w-full sm:w-auto text-teal-400 hover:text-teal-300 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-2 py-2 px-4 rounded-lg hover:bg-slate-900">
                {#if isGenerating}
                    <svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                    Brainstorming...
                {:else}
                    ✨ Suggest AI Directions
                {/if}
            </button>
            <button onclick={() => saveDirection(manualText, true)} disabled={isSavingManual || !manualText} class="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 disabled:opacity-50 font-bold py-3 px-8 rounded-lg shadow-sm">
                {isSavingManual ? 'Saving...' : 'Save Direction'}
            </button>
        </div>
        {#if generationError}
            <p class="text-red-400 mt-4 text-sm font-semibold">{generationError}</p>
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
                        <textarea bind:value={aiGeneratedItems[index]} rows="3" disabled={discardingIndex === index} class="w-full bg-slate-950 text-teal-50 rounded-lg border-teal-500/30 focus:border-teal-400 py-3 px-4 mb-4 font-medium disabled:opacity-50"></textarea>
                       
                        {#if discardingIndex === index}
                            <div class="border-t border-slate-800 pt-4 mt-2 animate-in slide-in-from-top-2">
                                <p class="text-sm font-bold text-red-400 mb-2 flex items-center gap-2"><span>🗑️</span> Rejecting Idea (Rating: 1 ⭐)</p>
                                <p class="text-slate-400 text-xs mb-3">Explain why this direction isn't useful.</p>
                                <textarea bind:value={discardFeedbackText} rows="3" class="w-full bg-slate-950 text-slate-200 rounded-lg border-red-500/30 focus:border-red-400 py-3 px-4 mb-4 text-sm"></textarea>
                                <div class="flex justify-end gap-3">
                                    <button onclick={cancelDiscard} class="bg-transparent hover:bg-slate-800 text-slate-400 font-semibold py-2 px-4 rounded-lg text-sm">Cancel</button>
                                    <button onclick={() => submitRejection(index)} disabled={!discardFeedbackText} class="bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 font-bold py-2 px-6 rounded-lg text-sm">Submit Rejection</button>
                                </div>
                            </div>
                        {:else}
                            <div class="flex justify-end gap-3">
                                <button onclick={() => startDiscard(index)} class="bg-transparent hover:bg-red-500/10 text-slate-400 hover:text-red-400 border border-slate-700 font-semibold py-2 px-4 rounded-lg text-sm">Discard</button>
                                <button onclick={() => saveDirection(aiGeneratedItems[index], false, index)} class="bg-teal-600 hover:bg-teal-500 text-white font-bold py-2 px-6 rounded-lg text-sm">Accept & Save</button>
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
            <div class="flex justify-center mt-6 pt-4 border-t border-slate-800/50">
                 <button onclick={() => aiGeneratedItems = []} class="text-slate-500 hover:text-slate-300 text-sm font-medium">Clear AI suggestions</button>
            </div>
        </div>
    {/if}

    <div>
        <h3 class="text-xl font-bold text-slate-300 mb-6 border-b border-slate-800 pb-2">Saved Directions</h3>
        {#if savedDirections.length === 0}
            <div class="p-8 rounded-xl border border-slate-800 border-dashed text-center">
                <p class="text-slate-500">No directions saved yet.</p>
            </div>
        {:else}
            <div class="space-y-4">
                {#each savedDirections as dir}
                    <div class="bg-slate-950 rounded-xl border border-slate-700 shadow-md transition-all duration-200 {expandedItem === dir.id ? 'ring-1 ring-slate-500' : ''}">
                       
                        <div class="p-6 flex flex-col md:flex-row gap-4 items-start md:items-center">
                            <div class="flex-grow flex flex-col w-full">
                                <div class="flex justify-between items-start mb-2">
                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider {dir.source === 'user' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-purple-500/10 text-purple-400 border border-purple-500/20'}">
                                        {dir.source || 'Unknown'}
                                    </span>
                                </div>
                                {#if dir.local_rating}
                                    <div class="flex text-yellow-400 text-xs mb-2 items-center gap-1">
                                        {#each Array(5) as _, i}
                                            <span class="text-lg leading-none">{i < dir.local_rating ? '★' : '☆'}</span>
                                        {/each}
                                        <span class="text-slate-500 ml-1 font-semibold uppercase tracking-wider text-[10px]">Rated</span>
                                    </div>
                                {/if}
                                {#if editingItem === dir.id}
                                    <textarea bind:value={editString} rows="3" class="w-full bg-slate-900 text-white rounded-lg border-teal-500/50 py-2 px-3 mb-2 font-medium"></textarea>
                                    <div class="flex gap-2">
                                        <button onclick={() => updateDirection(dir.id)} class="text-xs bg-teal-600 text-white px-3 py-1.5 rounded font-bold hover:bg-teal-500">Save</button>
                                        <button onclick={() => editingItem = null} class="text-xs bg-slate-800 text-slate-300 px-3 py-1.5 rounded font-bold hover:bg-slate-700">Cancel</button>
                                    </div>
                                {:else}
                                    <div class="flex items-center gap-1.5 w-fit bg-slate-800/80 text-slate-400 px-2 py-1 rounded-md text-[11px] font-bold border border-slate-700">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                                        {ideaCounts[dir.id] || 0} Ideas
                                    </div> 
                                    <p class="whitespace-pre-wrap text-slate-200 leading-relaxed text-sm md:text-base pr-4">{dir.title}</p>
                                {/if}
                            </div>
                            <div class="flex flex-row md:flex-col gap-2 w-full md:w-48 mt-4 md:mt-0 pt-4 md:pt-0 border-t border-slate-800 md:border-none shrink-0">
                                <button onclick={() => onDirectionSelected(dir)} class="flex-1 md:flex-none bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 hover:border-teal-500 py-2.5 px-4 rounded-lg font-bold text-sm shadow-sm">
                                    💡 Ideas
                                </button>
                                <button onclick={() => toggleAccordion(dir.id)} class="flex-1 md:flex-none bg-slate-900 hover:bg-slate-800 text-slate-400 border border-slate-700 py-2.5 px-4 rounded-lg font-semibold text-sm flex items-center justify-center gap-2">
                                    {expandedItem === dir.id ? 'Close Panel' : 'Rate / Edit'}
                                </button>
                            </div>
                        </div>

                        {#if expandedItem === dir.id}
                            <div class="bg-slate-900/50 p-6 border-t border-slate-800 flex flex-col md:flex-row gap-8 animate-in slide-in-from-top-2 duration-200">
                                <div class="flex-grow space-y-4">
                                    <h4 class="text-sm font-bold text-teal-400 uppercase tracking-wider mb-2">Leave Feedback</h4>
                                    <div class="bg-slate-950 p-3 rounded-lg border border-slate-800 mb-2">
                                        <p class="text-slate-400 text-xs italic">"{dir.title}"</p>
                                    </div>
                                    <div class="flex items-center gap-1 cursor-pointer">
                                        {#each [1,2,3,4,5] as star}
                                            <button onclick={() => feedbackRating = star} class="text-2xl {feedbackRating >= star ? 'text-yellow-400' : 'text-slate-600'}">★</button>
                                        {/each}
                                    </div>
                                    <textarea bind:value={feedbackText} rows="2" placeholder="Why did you give this rating?" class="w-full bg-slate-950 text-slate-300 rounded-lg border-slate-700 py-2 text-sm"></textarea>
                                    <button onclick={() => submitFeedback(dir)} disabled={!feedbackRating || !feedbackText} class="bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50 border border-slate-600 text-xs font-bold py-2 px-4 rounded shadow-sm">Submit Feedback</button>
                                </div>
                                <div class="md:w-48 shrink-0 flex flex-col justify-end gap-3 border-t md:border-l border-slate-800 pt-4 md:pt-0 md:pl-6">
                                    <button onclick={() => startEditing(dir)} class="text-left text-sm font-bold text-slate-400 hover:text-slate-200 flex items-center gap-2">✏️ Edit Text</button>
                                    <button onclick={() => deleteDirection(dir.id)} class="text-left text-sm font-bold text-slate-400 hover:text-red-400 flex items-center gap-2">🗑️ Delete</button>
                                </div>
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>