<script>
    import SessionHub from '$lib/SessionHub.svelte';
    import LeverWorkspace from '$lib/LeverWorkspace.svelte';
    import HypothesisWorkspace from '$lib/HypothesisWorkspace.svelte';
    import DirectionWorkspace from '$lib/DirectionWorkspace.svelte';
    import IdeaWorkspace from '$lib/IdeaWorkspace.svelte';
    import KnowledgeWorkspace from '$lib/KnowledgeWorkspace.svelte';
    // We will build this next!
    import TestResultsWorkspace from '$lib/TestResultsWorkspace.svelte';

    // Top Level Navigation
    let currentTab = $state('ideation'); // 'ideation', 'knowledge', or 'results'

    // Ideation Drill-Down State
    let activeSessionId = $state(null);
    let activeLever = $state(null);
    let activeHypothesis = $state(null);
    let activeDirection = $state(null);

    function exitToHub() {
        activeSessionId = null;
        activeLever = null;
        activeHypothesis = null;
        activeDirection = null;
    }
</script>

<main class="min-h-screen bg-slate-950 p-4 md:p-8 flex flex-col font-sans">
   
    {#if !activeSessionId}
        <div class="max-w-6xl mx-auto w-full mb-8 overflow-x-auto">
            <div class="inline-flex bg-slate-900 border border-slate-800 p-1.5 rounded-xl shadow-sm whitespace-nowrap min-w-max">
                <button
                    onclick={() => currentTab = 'ideation'}
                    class="py-2.5 px-5 md:px-6 rounded-lg text-sm font-bold transition-all {currentTab === 'ideation' ? 'bg-slate-800 text-teal-300 shadow-sm' : 'text-slate-500 hover:text-slate-300'}">
                    🧠 Ideation Hub
                </button>
                <button
                    onclick={() => currentTab = 'knowledge'}
                    class="py-2.5 px-5 md:px-6 rounded-lg text-sm font-bold transition-all {currentTab === 'knowledge' ? 'bg-slate-800 text-teal-300 shadow-sm' : 'text-slate-500 hover:text-slate-300'}">
                    📚 Knowledge Base
                </button>
                <button
                    onclick={() => currentTab = 'results'}
                    class="py-2.5 px-5 md:px-6 rounded-lg text-sm font-bold transition-all {currentTab === 'results' ? 'bg-slate-800 text-teal-300 shadow-sm' : 'text-slate-500 hover:text-slate-300'}">
                    📊 Test Results
                </button>
            </div>
        </div>
    {/if}

    <div class="flex-grow flex flex-col items-center justify-center">
        {#if !activeSessionId}
           
            {#if currentTab === 'ideation'}
                <SessionHub onSessionSelected={(id) => activeSessionId = id} />
            {:else if currentTab === 'knowledge'}
                <KnowledgeWorkspace />
            {:else if currentTab === 'results'}
                <TestResultsWorkspace />
            {/if}

        {:else if !activeLever}
            <LeverWorkspace sessionId={activeSessionId} onEndSession={exitToHub} onLeverSelected={(lever) => activeLever = lever} />
        {:else if !activeHypothesis}
            <HypothesisWorkspace lever={activeLever} onBack={() => activeLever = null} onHypothesisSelected={(hyp) => activeHypothesis = hyp} />
        {:else if !activeDirection}
            <DirectionWorkspace hypothesis={activeHypothesis} lever={activeLever} onBack={() => activeHypothesis = null} onDirectionSelected={(dir) => activeDirection = dir} />
        {:else}
            <IdeaWorkspace direction={activeDirection} hypothesis={activeHypothesis} lever={activeLever} onBack={() => activeDirection = null} />
        {/if}
    </div>
</main>