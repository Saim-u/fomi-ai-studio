'use client';

import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import Image from 'next/image';
import {
  ZoomIn,
  ZoomOut,
  GitBranch,
  Sparkles,
  Download,
  Eye,
} from 'lucide-react';
import { cn, downloadImage } from '../../lib/utils';
import Button from '../ui/Button';

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.2;
const clampZoom = (value) => Math.min(Math.max(value, MIN_ZOOM), MAX_ZOOM);

/**
 * SpatialCanvas
 * An interactive, pannable and zoomable visual tree canvas.
 * Dark dot grid, surface-dark node cards with 1px borders, clean Bezier branch
 * curves, and native-feeling single-finger pan + pinch-to-zoom on touch devices.
 */
export default function SpatialCanvas({
  nodes = [],
  activeBranchParentId,
  selectedCompareIds = [],
  onToggleCompare,
  onBranchFromNode,
  onPreviewNode,
  onUpscaleNode,
  onToggleFavorite,
  onShowToast,
  isGenerating = false,
}) {
  const containerRef = useRef(null);
  const pointersRef = useRef(new Map());
  const gestureRef = useRef({ mode: null });
  const panRef = useRef({ x: 32, y: 32 });
  const zoomRef = useRef(1);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 32, y: 32 });
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredEdge, setHoveredEdge] = useState(null);

  const updatePan = useCallback((next) => {
    panRef.current = next;
    setPan(next);
  }, []);

  const updateZoom = useCallback((next) => {
    const clamped = clampZoom(next);
    zoomRef.current = clamped;
    setZoom(clamped);
    return clamped;
  }, []);

  // Give mobile a tighter initial framing so the first node is fully visible
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(max-width: 767px)').matches) {
      updatePan({ x: 14, y: 18 });
      updateZoom(0.9);
    }
  }, [updatePan, updateZoom]);

  // Native non-passive wheel listener for ctrl/⌘ + wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();

      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const previousZoom = zoomRef.current;
      const nextZoom = updateZoom(previousZoom * factor);
      const scale = nextZoom / previousZoom;
      const currentPan = panRef.current;

      updatePan({
        x: mx - (mx - currentPan.x) * scale,
        y: my - (my - currentPan.y) * scale,
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [updatePan, updateZoom]);

  // Calculate layout coordinates for nodes in a clean spatial tree.
  // Nodes arrive newest first, so we reverse them: every parent is placed
  // before its children and can be looked up in the map.
  const positionedNodes = useMemo(() => {
    const ordered = [...nodes].reverse();
    const nodeMap = new Map();
    let rootCount = 0;

    return ordered.map((node, index) => {
      const parent = node.parentId ? nodeMap.get(node.parentId) : null;

      let x, y;
      if (parent) {
        // Child branch node: offset to the right, staggered vertically
        const siblingIndex = parent.childCount || 0;
        parent.childCount = siblingIndex + 1;
        x = parent.x + 320;
        y = parent.y + siblingIndex * 260 - 40;
      } else {
        // Root spine node (or orphan): stack down the primary column
        x = 100;
        y = 120 + rootCount * 360;
        rootCount++;
      }

      const positioned = {
        ...node,
        x,
        y,
        width: 250,
        height: 310,
        childCount: 0,
        rootNumber: parent ? null : rootCount,
      };
      nodeMap.set(node.id, positioned);
      return positioned;
    });
  }, [nodes]);

  const getTouchPointers = () =>
    Array.from(pointersRef.current.values()).filter((p) => p.pointerType === 'touch');

  const handlePointerDown = (e) => {
    const isTouch = e.pointerType === 'touch';
    const isInteractive = Boolean(
      e.target.closest('button, input, a, article, label, [role="button"]')
    );

    if (!isTouch && e.button !== 0) return;

    if (isTouch) {
      pointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
      });

      const touches = getTouchPointers();

      if (touches.length === 1) {
        if (isInteractive) return;
        gestureRef.current = {
          mode: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startPan: panRef.current,
        };
        setIsPanning(true);
      } else if (touches.length === 2) {
        const [a, b] = touches;
        gestureRef.current = {
          mode: 'pinch',
          startDistance: Math.hypot(b.x - a.x, b.y - a.y) || 1,
          startZoom: zoomRef.current,
          startCenter: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          startPan: panRef.current,
        };
        setIsPanning(false);
      }
      return;
    }

    if (isInteractive) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      pointerType: e.pointerType,
    });
    gestureRef.current = {
      mode: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      startPan: panRef.current,
    };
    setIsPanning(true);
  };

  const handlePointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;

    pointersRef.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      pointerType: e.pointerType,
    });

    const gesture = gestureRef.current;

    if (gesture.mode === 'pinch') {
      const touches = getTouchPointers();
      if (touches.length < 2) return;

      const [a, b] = touches;
      const distance = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nextZoom = clampZoom(gesture.startZoom * (distance / gesture.startDistance));
      const scale = nextZoom / gesture.startZoom;

      zoomRef.current = nextZoom;
      setZoom(nextZoom);
      updatePan({
        x: center.x - (gesture.startCenter.x - gesture.startPan.x) * scale,
        y: center.y - (gesture.startCenter.y - gesture.startPan.y) * scale,
      });
      return;
    }

    if (gesture.mode === 'pan') {
      updatePan({
        x: gesture.startPan.x + (e.clientX - gesture.startX),
        y: gesture.startPan.y + (e.clientY - gesture.startY),
      });
    }
  };

  const handlePointerEnd = (e) => {
    pointersRef.current.delete(e.pointerId);

    if (e.pointerType !== 'touch') {
      gestureRef.current = { mode: null };
      setIsPanning(false);
      return;
    }

    const touches = getTouchPointers();

    if (touches.length === 1) {
      const [remaining] = touches;
      gestureRef.current = {
        mode: 'pan',
        startX: remaining.x,
        startY: remaining.y,
        startPan: panRef.current,
      };
      setIsPanning(true);
    } else if (touches.length >= 2) {
      const [a, b] = touches;
      gestureRef.current = {
        mode: 'pinch',
        startDistance: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        startZoom: zoomRef.current,
        startCenter: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        startPan: panRef.current,
      };
      setIsPanning(false);
    } else {
      gestureRef.current = { mode: null };
      setIsPanning(false);
    }
  };

  const zoomByStep = (delta) => {
    const previousZoom = zoomRef.current;
    const nextZoom = updateZoom(previousZoom + delta);
    const scale = nextZoom / previousZoom;
    const el = containerRef.current;
    const cx = el ? el.clientWidth / 2 : 0;
    const cy = el ? el.clientHeight / 2 : 0;
    const currentPan = panRef.current;
    updatePan({
      x: cx - (cx - currentPan.x) * scale,
      y: cy - (cy - currentPan.y) * scale,
    });
  };

  const resetView = () => {
    updateZoom(1);
    updatePan({ x: 32, y: 32 });
  };

  return (
    <div
      ref={containerRef}
      role="application"
      aria-label="Spatial canvas. Drag to pan and pinch to zoom."
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={cn(
        'main-content relative flex-1 w-full min-w-0 overflow-hidden rounded-panel select-none touch-none',
        'min-h-[calc(100dvh-15rem)] md:min-h-[calc(100dvh-180px)]',
        'bg-canvas border border-border-subtle shadow-subtle cursor-grab active:cursor-grabbing'
      )}
      style={{
        backgroundImage: 'radial-gradient(circle, #2E2E2E 1px, transparent 1px)',
        backgroundSize: `${28 * zoom}px ${28 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
        touchAction: 'none',
        overscrollBehavior: 'contain',
      }}
    >
      {/* Canvas Floating Navigation Controls */}
      <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-30 flex items-center gap-1 p-1 rounded-card bg-surface-elevated/95 backdrop-blur-md border border-border-subtle shadow-elevated">
        <button
          type="button"
          onClick={() => zoomByStep(0.15)}
          title="Zoom In"
          aria-label="Zoom In"
          className="p-1.5 rounded-btn text-content-secondary hover:text-content-primary hover:bg-base-subtle transition-colors"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomByStep(-0.15)}
          title="Zoom Out"
          aria-label="Zoom Out"
          className="p-1.5 rounded-btn text-content-secondary hover:text-content-primary hover:bg-base-subtle transition-colors"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <div className="w-px h-3.5 bg-border-subtle mx-0.5" />
        <button
          type="button"
          onClick={resetView}
          title="Reset View (100%)"
          aria-label="Reset View"
          className="px-2 py-1 rounded-btn text-xs font-mono text-content-secondary hover:text-content-primary hover:bg-base-subtle transition-colors"
        >
          {Math.round(zoom * 100)}%
        </button>
      </div>

      {/* Canvas Top-Left Title Pill */}
      <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-30 flex items-center gap-2 p-1.5 px-2.5 sm:px-3 rounded-card bg-surface-elevated/95 backdrop-blur-md border border-border-subtle shadow-elevated text-xs">
        <GitBranch className="w-4 h-4 text-accent shrink-0" />
        <span className="font-medium text-content-primary hidden sm:inline">Iteration Trees</span>
        <span className="text-[10px] px-1.5 py-0.2 rounded-btn bg-accent-subtle text-accent font-mono font-medium border border-accent/30 whitespace-nowrap">
          {nodes.length} Nodes
        </span>
      </div>

      {/* Empty canvas hint */}
      {nodes.length === 0 && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 p-6 text-center pointer-events-none">
          <GitBranch className="w-6 h-6 text-content-tertiary" />
          <p className="text-sm font-medium text-content-primary">
            {isGenerating ? 'Generating your first image...' : 'No images on the canvas yet'}
          </p>
          <p className="text-xs text-content-secondary max-w-xs">
            Type a prompt in the bar below and press Generate. Each result becomes a node you can branch from.
          </p>
        </div>
      )}

      {/* Pannable & Zoomable Scene */}
      <div
        className="absolute inset-0 origin-top-left transition-transform duration-75"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
      >
        {/* SVG Connector Lines joining parent generation nodes to children */}
        <svg className="absolute inset-0 w-[4000px] h-[4000px] pointer-events-none overflow-visible z-0">
          {positionedNodes.map((node) => {
            if (!node.parentId) return null;
            const parent = positionedNodes.find((p) => p.id === node.parentId);
            if (!parent) return null;

            // Compute curve from right edge of parent to left edge of child
            const startX = parent.x + parent.width;
            const startY = parent.y + 115;
            const endX = node.x;
            const endY = node.y + 115;
            const dx = Math.abs(endX - startX) * 0.5;

            const edgeKey = `edge-${parent.id}-${node.id}`;
            const isHovered = hoveredEdge === edgeKey;
            const isActive = parent.id === activeBranchParentId || node.id === activeBranchParentId;

            const strokeColor = isActive || isHovered ? '#EA580C' : '#404040';

            return (
              <g
                key={edgeKey}
                className="pointer-events-auto cursor-pointer"
                onMouseEnter={() => setHoveredEdge(edgeKey)}
                onMouseLeave={() => setHoveredEdge(null)}
              >
                {/* Invisible wider hit target */}
                <path
                  d={`M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="16"
                />
                {/* Visible 2px Bezier curve */}
                <path
                  d={`M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2"
                  strokeDasharray={isHovered || isActive ? '6 4' : 'none'}
                  className={cn(
                    'transition-colors duration-150',
                    (isHovered || isActive) && 'animate-dash-flow'
                  )}
                />
                {/* Node connection terminal dot */}
                <circle
                  cx={endX}
                  cy={endY}
                  r="3.5"
                  fill={strokeColor}
                  className="transition-colors duration-150"
                />
              </g>
            );
          })}
        </svg>

        {/* Render Tree Nodes */}
        {positionedNodes.map((node, index) => {
          const isBranchParent = node.id === activeBranchParentId;
          const isCompareSelected = selectedCompareIds.includes(node.id);

          return (
            <article
              key={node.id}
              style={{
                transform: `translate(${node.x}px, ${node.y}px)`,
                width: `${node.width}px`,
              }}
              className={cn(
                'absolute rounded-card bg-surface-dark border p-3 flex flex-col gap-2.5 transition-all duration-150 ease-premium group z-10',
                isBranchParent
                  ? 'border-accent ring-2 ring-accent ring-offset-2 ring-offset-canvas shadow-elevated'
                  : isCompareSelected
                  ? 'border-accent ring-2 ring-accent/40 shadow-elevated'
                  : 'border-border-subtle hover:border-accent hover:shadow-elevated hover:-translate-y-0.5'
              )}
            >
              {/* Node Header (Root / Branch tags) */}
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full',
                      node.parentId ? 'bg-accent' : 'bg-content-secondary'
                    )}
                  />
                  <span
                    className={cn(
                      'font-mono uppercase text-[10px] tracking-wider',
                      node.parentId ? 'text-accent font-medium' : 'text-content-secondary'
                    )}
                  >
                    {node.parentId ? `Branch #${node.id.slice(-4)}` : `Root #${node.rootNumber ?? index + 1}`}
                  </span>
                </div>

                {/* Compare Checkbox */}
                <label className="flex items-center gap-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isCompareSelected}
                    onChange={() => onToggleCompare?.(node.id)}
                    className="w-3.5 h-3.5 rounded-[4px] border-border-strong bg-surface-elevated text-accent focus:ring-accent focus:ring-offset-0 cursor-pointer"
                  />
                  <span className="text-[10px] text-content-secondary">Compare</span>
                </label>
              </div>

              {/* Node Image */}
              <div
                onClick={() => onPreviewNode?.(node)}
                className="relative w-full aspect-square rounded-btn overflow-hidden bg-base-subtle border border-border-subtle cursor-pointer group/img"
              >
                <Image
                  src={node.url}
                  alt={node.prompt}
                  fill
                  sizes="260px"
                  className="object-cover transition-transform duration-200 group-hover/img:scale-105"
                />
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center">
                  <Eye className="w-5 h-5 text-white" />
                </div>
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.2 rounded-btn bg-canvas/80 backdrop-blur-sm border border-border-subtle text-[9px] font-mono text-content-primary">
                  {node.aspectRatio}
                </span>
              </div>

              {/* Node Prompt */}
              <p className="text-xs text-content-primary line-clamp-2 leading-relaxed font-normal">
                "{node.prompt}"
              </p>

              {/* Node Footer Actions */}
              <div className="flex items-center justify-between pt-1.5 border-t border-border-subtle gap-1.5">
                <Button
                  variant={isBranchParent ? 'primary' : 'secondary'}
                  size="xs"
                  onClick={() => onBranchFromNode?.(node)}
                  leftIcon={<GitBranch className="w-3 h-3" />}
                  className="flex-1 text-[11px]"
                >
                  {isBranchParent ? 'Branching' : 'Branch'}
                </Button>

                <button
                  type="button"
                  onClick={() => onUpscaleNode?.(node)}
                  title="Upscale 4K"
                  aria-label="Upscale 4K"
                  className="p-1.5 rounded-btn bg-base-subtle hover:bg-base-muted text-content-secondary hover:text-content-primary border border-border-subtle transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => downloadImage(node.url, `node-${node.seed}.jpg`)}
                  title="Download"
                  aria-label="Download node image"
                  className="p-1.5 rounded-btn bg-base-subtle hover:bg-base-muted text-content-secondary hover:text-content-primary border border-border-subtle transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
