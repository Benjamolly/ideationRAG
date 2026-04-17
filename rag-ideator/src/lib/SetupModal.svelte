<script>
    import { env } from '$env/dynamic/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';

    let { onSessionCreated } = $props();

    // --- WIZARD STATE ---
    let currentStep = $state(1); // 1 = Hub, 2 = New Session Setup
    let isNewProblem = $state(true);
    let isLoadingData = $state(true); // For initial Supabase fetch
    let isLoadingAction = $state(false); // For button clicks

    // --- DB DATA ARRAYS ---
    let sessionsList = $state([]);
    let problemsList = $state([]);

    // --- FORM VARIABLES ---
    let selectedSessionId = $state(''); // For Resuming
    let selectedProblemId = $state(''); // For New Session -> Existing Problem
   
    // For New Session -> New Problem
    let problemArea = $state('');
    let behaviouralSignals = $state('');
    let description = $state('');

    // Fetch data when component loads
    onMount(async () => {
        try {
            // Fetch Sessions (Latest first)
            const { data: sessions } = await supabase
                .from('sessions')
                .select('problem_area, id, created_at')
                .order('created_at', { ascending: false });
            if (sessions) sessionsList = sessions;

            // Fetch Problems (Latest first)
            const { data: problems } = await supabase
                .from('problem_definitions')
                .select('id, area')
                .order('created_at', { ascending: false });
            if (problems) problemsList = problems;

        } catch (error) {
            console.error("Error fetching from Supabase:", error);
        } finally {
            isLoadingData = false;
        }
    });

    /** @param {SubmitEvent} event */
    function resumeSession(event) {
        event.preventDefault();
        if (selectedSessionId) {
            onSessionCreated(selectedSessionId);
        }
    }

    /** @param {SubmitEvent} event */
    async function startNewSession(event) {
        event.preventDefault();
        isLoadingAction = true;

        const webhookUrl = env.PUBLIC_N8N_SESSION_WEBHOOK;
        let payload = isNewProblem
            ? { problem_area: problemArea, behavioural_signals: behaviouralSignals, description: description }
            : { problem_definition_id: selectedProblemId };

        try {
            const response = await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
           
            const data = await response.json();
            onSessionCreated(data.session_id);

        } catch (error) {
            console.error("System Error:", error);
            alert("Failed to initialize session. Check the console for details.");
        } finally {
            isLoadingAction = false;
        }
    }
</script>

<div class="w-full max-w-3xl bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 transition-all">
   
    {#if isLoadingData}
        <div class="flex flex-col items-center justify-center py-12">
            <svg class="animate-spin h-8 w-8 text-teal-400 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
            <p class="text-slate-400 font-medium">Syncing with database...</p>
        </div>

    {:else if currentStep === 1}
        <h1 class="text-3xl font-bold text-teal-300 mb-2">Welcome to the Command Center</h1>
        <p class="text-slate-300 mb-8 text-lg">Choose a path to begin your ideation process.</p>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
           
            <form onsubmit={resumeSession} class="bg-slate-950 p-6 rounded-xl border border-slate-800 flex flex-col h-full">
                <h2 class="text-xl font-bold text-slate-200 mb-2 flex items-center gap-2">
                    🔄 Resume Session
                </h2>
                <p class="text-sm text-slate-400 mb-6">Pick up exactly where you left off.</p>
               
                <div class="flex-grow">
                    <label for="sessionSelect" class="block text-sm font-bold text-slate-300 mb-2">Select Recent Session</label>
                    <select id="sessionSelect" bind:value={selectedSessionId} class="w-full bg-slate-900 text-white rounded-lg border-slate-700 shadow-sm focus:border-cyan-400 focus:ring-cyan-400 py-3 mb-4" required>
                        <option value="" disabled>-- Choose a session --</option>
                        {#each sessionsList as session}
                            <option value={session.id}>
                                {new Date(session.created_at).toLocaleDateString()} - {session.problem_area}
                            </option>
                        {/each}
                    </select>
                </div>

                <button type="submit" disabled={!selectedSessionId} class="w-full bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-cyan-400 font-bold py-3 px-4 rounded-lg transition-all border border-slate-700">
                    Enter Workspace
                </button>
            </form>

            <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 flex flex-col h-full border-t-4 border-t-teal-500">
                <h2 class="text-xl font-bold text-slate-200 mb-2 flex items-center gap-2">
                    ✨ New Session
                </h2>
                <p class="text-sm text-slate-400 mb-6">Start a fresh ideation workshop.</p>
               
                <div class="flex-grow flex items-center justify-center py-4">
                    <p class="text-slate-500 text-center italic px-4">Define a new problem space or tackle an existing one with new levers.</p>
                </div>

                <button onclick={() => currentStep = 2} class="w-full bg-gradient-to-r from-teal-500 to-cyan-600 hover:from-teal-400 hover:to-cyan-500 text-slate-950 font-bold py-3 px-4 rounded-lg transition-all shadow-lg shadow-teal-500/20">
                    Start Setup &rarr;
                </button>
            </div>
        </div>

    {:else if currentStep === 2}
        <button onclick={() => currentStep = 1} class="text-slate-400 hover:text-teal-400 text-sm font-bold mb-6 flex items-center gap-1 transition-colors">
            &larr; Back to Hub
        </button>

        <h1 class="text-3xl font-bold text-teal-300 mb-3">Define the Problem Space</h1>
       
        <div class="flex gap-4 mb-8 bg-slate-950 p-2 rounded-lg border border-slate-700">
            <button class="flex-1 py-3 rounded-md font-bold transition-all duration-200 {isNewProblem ? 'bg-slate-800 text-teal-300 shadow-md border border-slate-600' : 'text-slate-300 hover:text-white hover:bg-slate-800/50'}" onclick={() => isNewProblem = true}>
                Create New Problem
            </button>
            <button class="flex-1 py-3 rounded-md font-bold transition-all duration-200 {!isNewProblem ? 'bg-slate-800 text-teal-300 shadow-md border border-slate-600' : 'text-slate-300 hover:text-white hover:bg-slate-800/50'}" onclick={() => isNewProblem = false}>
                Use Existing Problem
            </button>
        </div>

        <form onsubmit={startNewSession} class="space-y-6">
            {#if isNewProblem}
                <div>
                    <label for="problemArea" class="block text-sm font-bold text-slate-200 mb-2">Problem Area</label>
                    <input type="text" id="problemArea" bind:value={problemArea} placeholder="e.g., Checkout Friction" class="w-full bg-slate-950 text-white placeholder-slate-400 rounded-lg border-slate-600 shadow-sm focus:border-teal-400 focus:ring-teal-400 py-3" required />
                </div>
                <div>
                    <label for="signals" class="block text-sm font-bold text-slate-200 mb-2">Behavioural Signals</label>
                    <input type="text" id="signals" bind:value={behaviouralSignals} placeholder="e.g., High drop off at payment screen" class="w-full bg-slate-950 text-white placeholder-slate-400 rounded-lg border-slate-600 shadow-sm focus:border-teal-400 focus:ring-teal-400 py-3" required />
                </div>
                <div>
                    <label for="description" class="block text-sm font-bold text-slate-200 mb-2">Description</label>
                    <textarea id="description" bind:value={description} rows="4" placeholder="e.g., Users are leaving when they see the excess amount." class="w-full bg-slate-950 text-white placeholder-slate-400 rounded-lg border-slate-600 shadow-sm focus:border-teal-400 focus:ring-teal-400 py-3" required></textarea>
                </div>
            {:else}
                <div>
                    <label for="problemSelect" class="block text-sm font-bold text-slate-200 mb-2">Select Existing Problem</label>
                    <select id="problemSelect" bind:value={selectedProblemId} class="w-full bg-slate-950 text-white rounded-lg border-slate-600 shadow-sm focus:border-cyan-400 focus:ring-cyan-400 py-3" required>
                        <option value="" disabled>-- Choose a problem --</option>
                        {#each problemsList as problem}
                            <option value={problem.id}>
                                {problem.problem_area}
                            </option>
                        {/each}
                    </select>
                </div>
            {/if}

            <button type="submit" disabled={isLoadingAction} class="w-full mt-8 bg-gradient-to-r from-teal-400 to-cyan-500 hover:from-teal-300 hover:to-cyan-400 disabled:from-slate-600 disabled:to-slate-700 text-slate-950 disabled:text-slate-400 font-extrabold text-lg py-4 px-4 rounded-xl transition-all shadow-lg flex justify-center items-center">
                {#if isLoadingAction}
                    <svg class="animate-spin mr-2 h-5 w-5 text-slate-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                    Initializing...
                {:else}
                    Initialize Workspace
                {/if}
            </button>
        </form>
    {/if}
</div>