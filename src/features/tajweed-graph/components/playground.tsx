'use client';

import '@xyflow/react/dist/style.css';

import { useQuery } from '@tanstack/react-query';
import {
  Background,
  BackgroundVariant,
  type ColorMode,
  Controls,
  type Edge as FlowEdge,
  type Node as FlowNode,
  // MiniMap,
  Panel,
  ReactFlow,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import { CircleHelpIcon, TrophyIcon } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useMounted } from '@/hooks/use-mounted';
import { getLocaleDir } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';
import { cn } from '@/lib/utils';

import { usePlaygroundParams } from '../hooks/use-playground-params';
import { usePlaygroundTour } from '../hooks/use-playground-tour';
import { getFocusCategory, resolveFocusNodeId } from '../lib/focus-node';
import {
  applyEdgesHighlight,
  applyNodesHighlight,
  buildLayoutedGraph,
} from '../lib/graph-highlight';
import { getRootLetters } from '../lib/letter';
import { usePlaygroundStore } from '../providers/playground';
import { useQuizStore } from '../providers/quiz';
import { getPlaygroundDataOpt } from '../queries/tajweed-graph';
import { type EdgeStyleOptions, PARAM_FOCUS } from '../schemas/graph';
import type { Letter } from '../schemas/letter';
import { CanvasEdges } from './canvas-edges';
import { GraphFilter } from './graph-filter';
import { GraphLegend } from './graph-legend';
import { TAJWEED_NODE_TYPES } from './tajweed-graph-nodes';

/**
 * Lazy load Quiz component - only shown when dialog is open
 */
const Quiz = dynamic(() => import('./quiz').then((mod) => mod.Quiz), {
  ssr: false,
});

/**
 * Lazy load GraphDownload - not critical for initial render
 */
const GraphDownload = dynamic(
  () => import('./graph-download').then((mod) => mod.GraphDownload),
  { ssr: false },
);

const EMPTY_EDGES: FlowEdge[] = [];
const PRO_OPTIONS = { hideAttribution: true };
const FIT_VIEW_OPTIONS = { padding: 0.2 };

function usePlaygroundHighlight(
  nodes: FlowNode[],
  edges: FlowEdge[],
  edgeStyle: EdgeStyleOptions,
) {
  const selectedNodeId = usePlaygroundStore((s) => s.selectedNodeId);
  const connectedNodeIds = usePlaygroundStore((s) => s.connectedNodeIds);
  const connectedEdgeIds = usePlaygroundStore((s) => s.connectedEdgeIds);
  const updateHighlight = usePlaygroundStore((s) => s.updateHighlight);

  const highlightedNodes = useMemo(
    () => applyNodesHighlight(nodes, selectedNodeId, connectedNodeIds),
    [nodes, connectedNodeIds, selectedNodeId],
  );

  const highlightedEdges = useMemo(
    () =>
      applyEdgesHighlight(edges, {
        selectedNodeId,
        connectedEdgeIds,
        edgeStyle,
      }),
    [edges, connectedEdgeIds, selectedNodeId, edgeStyle],
  );

  // Debounce ref for highlight updates
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  // Handle node click - debounced to prevent rapid highlight recalculations
  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: FlowNode) => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }

      highlightTimeoutRef.current = setTimeout(() => {
        // Toggle selection: if same node clicked again, deselect
        const newSelectedId = selectedNodeId === node.id ? null : node.id;
        updateHighlight(newSelectedId, edges);
      }, 100);
    },
    [selectedNodeId, edges, updateHighlight],
  );

  // Handle pane click - debounced to clear selection
  const handlePaneClick = useCallback(() => {
    if (highlightTimeoutRef.current) {
      clearTimeout(highlightTimeoutRef.current);
    }

    highlightTimeoutRef.current = setTimeout(() => {
      updateHighlight(null, edges);
    }, 100);
  }, [edges, updateHighlight]);

  return {
    highlightedNodes,
    highlightedEdges,
    handleNodeClick,
    handlePaneClick,
  };
}

type PlaygroundFilterPanelProps = Readonly<{
  dir: 'ltr' | 'rtl';
  letters: readonly Letter[];
  onParamChange: (name: string, value: string) => void;
}>;

function PlaygroundFilterPanel({
  dir,
  letters,
  onParamChange,
}: PlaygroundFilterPanelProps) {
  const viewMode = usePlaygroundStore((s) => s.viewMode);
  const layoutMode = usePlaygroundStore((s) => s.layoutMode);
  const hierarchyDirection = usePlaygroundStore((s) => s.hierarchyDirection);
  const selectedLetterId = usePlaygroundStore((s) => s.selectedLetterId);
  const edgeStyle = usePlaygroundStore((s) => s.edgeStyle);
  const isTraitVisible = usePlaygroundStore((s) => s.isTraitVisible);
  const isArticulationVisible = usePlaygroundStore(
    (s) => s.isArticulationVisible,
  );
  const isFilterOpen = usePlaygroundStore((s) => s.isFilterOpen);
  const isLegendOpen = usePlaygroundStore((s) => s.isLegendOpen);
  const setViewMode = usePlaygroundStore((s) => s.setViewMode);
  const setLayoutMode = usePlaygroundStore((s) => s.setLayoutMode);
  const setHierarchyDirection = usePlaygroundStore(
    (s) => s.setHierarchyDirection,
  );
  const setSelectedLetterId = usePlaygroundStore((s) => s.setSelectedLetterId);
  const setEdgeStyle = usePlaygroundStore((s) => s.setEdgeStyle);
  const setIsTraitVisible = usePlaygroundStore((s) => s.setIsTraitVisible);
  const setIsArticulationVisible = usePlaygroundStore(
    (s) => s.setIsArticulationVisible,
  );
  const setIsFilterOpen = usePlaygroundStore((s) => s.setIsFilterOpen);
  const setIsLegendOpen = usePlaygroundStore((s) => s.setIsLegendOpen);

  return (
    <Panel
      position={dir === 'ltr' ? 'top-left' : 'top-right'}
      className={cn(
        'm-0! flex w-full flex-col gap-2 p-3 sm:w-auto',
        dir === 'rtl' && 'items-end',
      )}
    >
      <GraphFilter
        dir={dir}
        isOpen={isFilterOpen}
        onOpenChange={setIsFilterOpen}
        viewMode={viewMode}
        layoutMode={layoutMode}
        hierarchyDirection={hierarchyDirection}
        edgeStyle={edgeStyle}
        isTraitVisible={isTraitVisible}
        isArticulationVisible={isArticulationVisible}
        letters={letters}
        selectedLetterId={selectedLetterId}
        onViewModeChange={setViewMode}
        onLayoutModeChange={setLayoutMode}
        onHierarchyDirectionChange={setHierarchyDirection}
        onEdgeStyleChange={setEdgeStyle}
        onTraitVisibleChange={setIsTraitVisible}
        onArticulationVisibleChange={setIsArticulationVisible}
        onLetterSelect={setSelectedLetterId}
        onParamChange={onParamChange}
      />

      <GraphLegend
        dir={dir}
        isOpen={isLegendOpen}
        onOpenChange={setIsLegendOpen}
        isTraitVisible={isTraitVisible}
        isArticulationVisible={isArticulationVisible}
      />
    </Panel>
  );
}

type PlaygroundActionPanelsProps = Readonly<{
  dir: 'ltr' | 'rtl';
  edges: FlowEdge[];
  quizLabel: string;
  helpLabel: string;
  onOpenQuiz: () => void;
  onStartTour: () => void;
}>;

function PlaygroundActionPanels({
  dir,
  edges,
  quizLabel,
  helpLabel,
  onOpenQuiz,
  onStartTour,
}: PlaygroundActionPanelsProps) {
  return (
    <>
      <Panel
        position={dir === 'ltr' ? 'bottom-left' : 'bottom-right'}
        className={cn(
          'm-0! flex flex-col gap-2 p-3',
          dir === 'ltr' ? 'items-start' : 'items-end',
        )}
      >
        <Button
          id="tour-quiz"
          dir={dir}
          size="sm"
          onClick={onOpenQuiz}
          className="bg-linear-to-r from-accent-sky to-accent-sky-dark text-white"
        >
          <TrophyIcon className="size-4" />
          {quizLabel}
        </Button>
        <GraphDownload edges={edges} />
        <Button
          id="tour-help"
          dir={dir}
          variant="outline"
          size="sm"
          onClick={onStartTour}
          className="bg-background!"
        >
          <CircleHelpIcon className="size-4" />
          {helpLabel}
        </Button>
      </Panel>

      <Panel
        id="tour-controls"
        position={dir === 'ltr' ? 'bottom-right' : 'bottom-left'}
        className="m-3!"
      >
        <Controls className="static! m-0!" />
      </Panel>
    </>
  );
}

export function Playground() {
  const t = useTranslations('playground_page');
  const locale = useLocale() as Locale;
  const dir = getLocaleDir(locale);
  const { theme } = useTheme();
  const { isMounted } = useMounted();
  const colorMode = (isMounted ? theme : 'light') as ColorMode;

  const viewMode = usePlaygroundStore((s) => s.viewMode);
  const layoutMode = usePlaygroundStore((s) => s.layoutMode);
  const hierarchyDirection = usePlaygroundStore((s) => s.hierarchyDirection);
  const selectedLetterId = usePlaygroundStore((s) => s.selectedLetterId);
  const edgeStyle = usePlaygroundStore((s) => s.edgeStyle);
  const isTraitVisible = usePlaygroundStore((s) => s.isTraitVisible);
  const isArticulationVisible = usePlaygroundStore(
    (s) => s.isArticulationVisible,
  );
  const setViewMode = usePlaygroundStore((s) => s.setViewMode);
  const setLayoutMode = usePlaygroundStore((s) => s.setLayoutMode);
  const setHierarchyDirection = usePlaygroundStore(
    (s) => s.setHierarchyDirection,
  );
  const setSelectedLetterId = usePlaygroundStore((s) => s.setSelectedLetterId);
  const setEdgeStyle = usePlaygroundStore((s) => s.setEdgeStyle);
  const setIsFilterOpen = usePlaygroundStore((s) => s.setIsFilterOpen);
  const setIsLegendOpen = usePlaygroundStore((s) => s.setIsLegendOpen);
  const setIsArticulationVisible = usePlaygroundStore(
    (s) => s.setIsArticulationVisible,
  );
  const setIsTraitVisible = usePlaygroundStore((s) => s.setIsTraitVisible);
  const updateHighlight = usePlaygroundStore((s) => s.updateHighlight);
  const resetFilterSettings = usePlaygroundStore((s) => s.resetFilterSettings);
  const searchParams = useSearchParams();
  const focusParam = searchParams.get(PARAM_FOCUS);
  const lastAppliedFocusRef = useRef<string | null>(null);

  // Sync playground settings with URL query params
  const { clearPlaygroundParams, setPlaygroundParam } = usePlaygroundParams({
    currentSettings: {
      viewMode,
      layoutMode,
      hierarchyDirection,
      edgeShape: edgeStyle.shape,
      selectedLetterId,
    },
    onViewModeChange: setViewMode,
    onLayoutModeChange: setLayoutMode,
    onHierarchyDirectionChange: setHierarchyDirection,
    onEdgeShapeChange: (shape) => setEdgeStyle({ shape }),
    onLetterSelect: setSelectedLetterId,
  });

  const handleBeforeTourStart = useCallback(() => {
    setIsFilterOpen(true);
    setIsLegendOpen(true);
    resetFilterSettings();
    clearPlaygroundParams();
  }, [
    setIsFilterOpen,
    setIsLegendOpen,
    resetFilterSettings,
    clearPlaygroundParams,
  ]);

  const { startTour } = usePlaygroundTour({
    theme: colorMode,
    onBeforeStart: handleBeforeTourStart,
  });

  // Quiz state - to unmount playground canvas when quiz is active (performance optimization)
  const isQuizDialogOpen = useQuizStore((s) => s.isDialogOpen);
  const isQuizStarted = useQuizStore((s) => s.isStarted);
  const openQuizDialog = useQuizStore((s) => s.openDialog);

  const handleOpenQuizDialog = useCallback(() => {
    // trackEvent('quiz_dialog_opened', { locale, theme });
    openQuizDialog();
  }, [openQuizDialog]);

  // ReactFlow state (local, managed by ReactFlow)
  const { fitView } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges] = useState<FlowEdge[]>([]);

  // Fetch data from single consolidated query
  const { data: playgroundData } = useQuery(getPlaygroundDataOpt());
  const letters = useMemo(
    () => playgroundData?.letters ?? [],
    [playgroundData?.letters],
  );

  // Update nodes/edges when data or filters change
  // Data comes from SSR, so it's always available

  useEffect(() => {
    const data = {
      letters: playgroundData?.letters ?? [],
      letterArticulations: playgroundData?.letterArticulations ?? [],
      letterTraits: playgroundData?.letterTraits ?? [],
      articulationAreas: playgroundData?.articulationAreas ?? [],
      articulationPoints: playgroundData?.articulationPoints ?? [],
      traits: playgroundData?.traits ?? [],
      traitGroups: playgroundData?.traitGroups ?? [],
    };

    function updateLayout() {
      const focusCategory = getFocusCategory(focusParam);
      const effectiveArticulationVisible =
        focusCategory === 'articulation' ? true : isArticulationVisible;
      const effectiveTraitVisible =
        focusCategory === 'trait' ? true : isTraitVisible;

      if (focusCategory === 'articulation' && !isArticulationVisible) {
        setIsArticulationVisible(true);
      }
      if (focusCategory === 'trait' && !isTraitVisible) {
        setIsTraitVisible(true);
      }

      const { nodes: nodesWithLayoutInfo, edges: newEdges } =
        buildLayoutedGraph(data, {
          viewMode,
          layoutMode,
          hierarchyDirection,
          selectedLetterId,
          isTraitVisible: effectiveTraitVisible,
          isArticulationVisible: effectiveArticulationVisible,
          isFloating: edgeStyle.isFloating,
        });

      setNodes(nodesWithLayoutInfo);
      setEdges(newEdges);

      const targetNodeId = resolveFocusNodeId(focusParam, {
        articulationPoints: data.articulationPoints,
        traits: data.traits,
      });
      const shouldApplyFocus =
        targetNodeId !== null &&
        focusParam !== lastAppliedFocusRef.current &&
        nodesWithLayoutInfo.some((node) => node.id === targetNodeId);

      if (shouldApplyFocus) {
        lastAppliedFocusRef.current = focusParam;
        updateHighlight(targetNodeId, newEdges);
        return setTimeout(() => {
          void fitView({
            nodes: [{ id: targetNodeId }],
            padding: 0.5,
            duration: 300,
          });
        }, 50);
      }

      return setTimeout(() => {
        void fitView({ padding: 0.2, duration: 300 });
      }, 50);
    }

    const timer = updateLayout();
    return () => clearTimeout(timer);
  }, [
    playgroundData,
    viewMode,
    layoutMode,
    hierarchyDirection,
    edgeStyle.isFloating,
    selectedLetterId,
    isTraitVisible,
    isArticulationVisible,
    focusParam,
    setIsArticulationVisible,
    setIsTraitVisible,
    updateHighlight,
    fitView,
    setNodes,
  ]);

  const {
    highlightedNodes,
    highlightedEdges,
    handleNodeClick,
    handlePaneClick,
  } = usePlaygroundHighlight(nodes, edges, edgeStyle);

  // Letter selector lists the 29 root letters (waw/ya show both variants)
  const memoizedLetters = useMemo(() => getRootLetters(letters), [letters]);

  return (
    <>
      {/*
        Performance optimization: Unmount ReactFlow canvas when quiz is active.
        This prevents two ReactFlow instances from running simultaneously,
        which causes lag on mobile devices.
      */}
      {!isQuizStarted && (
        <div id="tour-canvas" className="h-[calc(100dvh-49px)]">
          <ReactFlow
            dir={dir}
            proOptions={PRO_OPTIONS}
            colorMode={colorMode}
            fitView
            fitViewOptions={FIT_VIEW_OPTIONS}
            nodes={highlightedNodes}
            edges={EMPTY_EDGES}
            onNodesChange={onNodesChange}
            nodeTypes={TAJWEED_NODE_TYPES}
            onNodeClick={handleNodeClick}
            onPaneClick={handlePaneClick}
            nodeDragThreshold={5}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            selectNodesOnDrag={false}
            elevateNodesOnSelect={false}
            elevateEdgesOnSelect={false}
            zoomOnDoubleClick={false}
            autoPanOnNodeDrag={false}
            autoPanOnNodeFocus={false}
            minZoom={0.1}
            maxZoom={2}
          >
            <CanvasEdges edges={highlightedEdges} />
            <PlaygroundFilterPanel
              dir={dir}
              letters={memoizedLetters}
              onParamChange={setPlaygroundParam}
            />
            <PlaygroundActionPanels
              dir={dir}
              edges={highlightedEdges}
              quizLabel={t('quiz.trigger')}
              helpLabel={t('tour.help_button')}
              onOpenQuiz={handleOpenQuizDialog}
              onStartTour={startTour}
            />

            {/* <MiniMap
              position="bottom-left"
              nodeColor={(node) => {
                if (node.type === 'letter') {
                  return '#F59E0B';
                }

                if (node.type === 'articulationArea' || node.type === 'articulationPoint') {
                  return '#0EA5E9';
                }

                if (node.type === 'traitGroup' || node.type === 'trait') {
                  return '#8B5CF6';
                }

                return '#64748b';
              }}
              maskColor={theme === 'dark' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(0, 0, 0, 0.5)'}
            /> */}

            <Background
              color="var(--flow-bg-pattern)"
              bgColor="var(--flow-bg-canvas)"
              className="rounded-lg"
              variant={BackgroundVariant.Dots}
              gap={viewMode === 'all' ? 50 : 20}
              size={viewMode === 'all' ? 2 : 1}
            />
          </ReactFlow>
        </div>
      )}
      {/* Quiz component rendered outside ReactFlow so it's always accessible */}
      {isQuizDialogOpen && <Quiz />}
    </>
  );
}
