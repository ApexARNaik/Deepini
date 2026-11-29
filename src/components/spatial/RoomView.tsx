"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { SpatialPhoto, SpatialHotspot, getPhotosForRoom, getHotspotsForPhoto, getHotspotById, uploadPhotoAndCreate, replaceSpatialPhoto, batchUpdateHotspotPoints, insertIntermediateSpatialPhoto, createHotspot, updateHotspot, getFullHotspotPath, getInventory, filterAndRankInventory, ComponentWithTotals, getHotspotComponents, updateHotspotComponents, getRoom, updatePhotoLabel, deleteSpatialPhoto, deleteHotspot, updateRoom, deleteRoom, reorderSpatialPhotos, isPersonalItem, undoInsertIntermediateSpatialPhoto, undoReplaceSpatialPhoto, restoreDeletedHotspot, serializeSpatialPhotoTree, restoreDeletedSpatialPhotoTree, moveSpatialHotspot, Project, getProjectsForHotspot, SpatialNote, ResolvedSpatialNote, getSpatialNotesForPhoto, createSpatialNote, updateSpatialNote, deleteSpatialNote, getActiveLoansForHotspotTree, returnLentComponent, Loan, getMultipleHotspotsSummary, parseHotspotLoanMeta, calculateLoanDaysRemaining } from "@/lib/api";
import { HotspotCanvas } from "./HotspotCanvas";
import { HotspotConfigModal } from "./HotspotConfigModal";
import { SpatialNoteModal } from "./SpatialNoteModal";
import { ImageUploadDropzone } from "./ImageUploadDropzone";
import { InsertIntermediateModal } from "./InsertIntermediateModal";
import { MoveHotspotModal } from "./MoveHotspotModal";
import { ComponentQuickViewModal } from "@/components/inventory/ComponentQuickViewModal";
import { ImagePreviewModal } from "@/components/inventory/ImagePreviewModal";
import { ThemedNumberInput } from "@/components/ThemedNumberInput";
import { LendModal } from "@/components/loans/LendModal";
import { ChevronRight, ChevronLeft, ChevronUp, ChevronDown, Plus, Edit2, X, Search, Archive, FolderArchive, ExternalLink, Trash2, GripVertical, MapPin, Crop, ImageIcon, RefreshCw, Layers, RotateCcw, ArrowRightLeft, SlidersHorizontal, Eye, StickyNote, Share2, CheckSquare, Square, Package, Compass, Clock } from "lucide-react";
import { useNetworkState } from "@/hooks/useNetworkState";
import Link from "next/link";
import { useRouter } from "next/navigation";

export type UndoAction =
  | {
      id: string;
      timestamp: number;
      type: 'insert_intermediate_photo';
      description: string;
      data: {
        parentHotspotId: string;
        intermediatePhotoId: string;
        intermediateHotspotId: string;
        childPhotoId: string;
        previousActivePhotoId: string;
        previousBreadcrumbChain: { id: string; label: string }[];
        previousParentHotspot: SpatialHotspot;
        previousChildPhoto: SpatialPhoto;
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'replace_photo_image';
      description: string;
      data: {
        photoId: string;
        previousImageUrl: string;
        previousHotspots: SpatialHotspot[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'create_hotspot';
      description: string;
      data: {
        createdHotspotId: string;
        photoId: string;
        createdHotspot: SpatialHotspot;
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'reshape_hotspot';
      description: string;
      data: {
        hotspotId: string;
        photoId: string;
        previousShapePoints: { x: number; y: number }[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'batch_update_hotspots';
      description: string;
      data: {
        photoId: string;
        previousHotspots: { id: string; shape_points: { x: number; y: number }[] }[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'update_hotspot_details';
      description: string;
      data: {
        hotspotId: string;
        photoId: string;
        previousHotspot: SpatialHotspot;
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'update_photo_label';
      description: string;
      data: {
        photoId: string;
        parentHotspotId?: string | null;
        previousLabel: string;
        previousParentHotspotLabel?: string | null;
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'reorder_photos';
      description: string;
      data: {
        previousPhotoOrders: { id: string; order_index: number }[];
        previousPhotosList: SpatialPhoto[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'delete_hotspot';
      description: string;
      data: {
        deletedHotspot: SpatialHotspot;
        deletedComponentLocations: { component_id: string; quantity: number }[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'delete_photo';
      description: string;
      data: {
        photoId: string;
        photoTree: {
          photos: SpatialPhoto[];
          hotspots: SpatialHotspot[];
          component_locations: { hotspot_id: string; component_id: string; quantity: number }[];
        };
        parentHotspotId: string | null;
        previousActivePhotoId: string | null;
        previousBreadcrumbChain: { id: string; label: string }[];
      };
    }
  | {
      id: string;
      timestamp: number;
      type: 'move_hotspot';
      description: string;
      data: {
        hotspotId: string;
        sourcePhotoId: string;
        targetPhotoId: string;
        previousShapePoints: { x: number; y: number }[];
        newShapePoints: { x: number; y: number }[];
        previousBreadcrumbChain: { id: string; label: string }[];
        targetBreadcrumbChain: { id: string; label: string }[];
        hotspotLabel: string;
      };
    };

const MAX_UNDO_STACK_SIZE = 50;

interface Props {
  roomId: string;
  locateHotspotId?: string;
}

export function RoomView({ roomId, locateHotspotId }: Props) {
  const { isOnline } = useNetworkState();
  const [photos, setPhotos] = useState<SpatialPhoto[]>([]);
  const [hotspots, setHotspots] = useState<SpatialHotspot[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showHotspotsList, setShowHotspotsList] = useState(false);
  const [showViewOptionsMenu, setShowViewOptionsMenu] = useState(false);
  const [hotspotSearchFilter, setHotspotSearchFilter] = useState("");
  const [editingHotspot, setEditingHotspot] = useState<SpatialHotspot | null>(null);
  const [reshapingHotspot, setReshapingHotspot] = useState<SpatialHotspot | null>(null);
  const [replacingImage, setReplacingImage] = useState(false);
  const [replaceImageNotice, setReplaceImageNotice] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [isUndoing, setIsUndoing] = useState(false);

  const pushUndoAction = useCallback((action: UndoAction) => {
    setUndoStack(prev => [...prev.slice(-(MAX_UNDO_STACK_SIZE - 1)), action]);
  }, []);

  const [insertIntermediateTarget, setInsertIntermediateTarget] = useState<{
    parentHotspot: SpatialHotspot;
    childPhoto: SpatialPhoto;
  } | null>(null);
  const [isInsertingIntermediate, setIsInsertingIntermediate] = useState(false);
  const [targetMoveHotspot, setTargetMoveHotspot] = useState<SpatialHotspot | null>(null);
  const [activeMoveSession, setActiveMoveSession] = useState<{
    hotspot: SpatialHotspot;
    sourcePhotoId: string;
    sourceBreadcrumbChain: { id: string; label: string }[];
  } | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  
  // Room Edit State
  const [isEditingRoomName, setIsEditingRoomName] = useState(false);
  const [editingRoomName, setEditingRoomName] = useState("");
  
  // Breadcrumb/drill-down state
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [breadcrumbChain, setBreadcrumbChain] = useState<{ id: string; label: string }[]>([]);
  const [roomName, setRoomName] = useState("Workshop");
  const [isEditingPhotoLabel, setIsEditingPhotoLabel] = useState(false);
  const [editingLabel, setEditingLabel] = useState("");
  const activePhoto = photos.find(p => p.id === activePhotoId);

  // Side Drawer State
  const [selectedLeafHotspot, setSelectedLeafHotspot] = useState<SpatialHotspot | null>(null);
  const [leafComponents, setLeafComponents] = useState<any[]>([]);
  const [leafProjects, setLeafProjects] = useState<(Project & { active_count?: number })[]>([]);
  const [allInventory, setAllInventory] = useState<ComponentWithTotals[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isAddingComponent, setIsAddingComponent] = useState(false);
  const [quickViewComponentId, setQuickViewComponentId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string; subtitle?: string } | null>(null);
  const [isExtendedHotspotsView, setIsExtendedHotspotsView] = useState(false);

  // Hotspot Lending & Loans State
  const [activeLeafLoans, setActiveLeafLoans] = useState<Loan[]>([]);
  const [lendTargetHotspot, setLendTargetHotspot] = useState<SpatialHotspot | null>(null);
  const [isReturningHotspotLoan, setIsReturningHotspotLoan] = useState(false);

  // Multi-Hotspot Selection & Batch Lending State
  const [selectedHotspotIds, setSelectedHotspotIds] = useState<Set<string>>(new Set());
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [batchHotspotSummary, setBatchHotspotSummary] = useState<{ totalComponents: number; totalUnits: number } | null>(null);
  const [lendTargetHotspotIds, setLendTargetHotspotIds] = useState<string[] | null>(null);

  // Clear multi-selection when active view changes
  useEffect(() => {
    setSelectedHotspotIds(new Set());
    setBatchHotspotSummary(null);
  }, [activePhotoId]);

  // Fetch aggregate summary whenever selectedHotspotIds changes
  useEffect(() => {
    if (selectedHotspotIds.size === 0) {
      setBatchHotspotSummary(null);
      return;
    }
    let active = true;
    getMultipleHotspotsSummary(Array.from(selectedHotspotIds))
      .then((summary) => {
        if (active) {
          setBatchHotspotSummary({
            totalComponents: summary.components.length,
            totalUnits: summary.totalUnits,
          });
        }
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [selectedHotspotIds]);

  const handleToggleSelectHotspot = useCallback((hs: SpatialHotspot | { id: string }) => {
    setSelectedHotspotIds((prev) => {
      const next = new Set(prev);
      if (next.has(hs.id)) {
        next.delete(hs.id);
      } else {
        next.add(hs.id);
      }
      return next;
    });
  }, []);

  const handleSelectAllHotspotsInView = useCallback(() => {
    setSelectedHotspotIds(new Set(hotspots.map((h) => h.id)));
  }, [hotspots]);

  const handleClearSelectedHotspots = useCallback(() => {
    setSelectedHotspotIds(new Set());
  }, []);

  // Sync active loans when a leaf hotspot is selected
  useEffect(() => {
    if (!selectedLeafHotspot) {
      setActiveLeafLoans([]);
      return;
    }
    getActiveLoansForHotspotTree(selectedLeafHotspot.id)
      .then(setActiveLeafLoans)
      .catch(console.error);
  }, [selectedLeafHotspot]);

  const handleReturnSingleLeafLoan = useCallback(async (loan: Loan) => {
    if (!selectedLeafHotspot) return;
    const compName = loan.component_name || loan.component?.name || (loan.loan_type === 'project' ? loan.project_name : "component");
    if (!confirm(`Return ${loan.quantity}x "${compName}" back to this location?`)) return;
    setIsReturningHotspotLoan(true);
    try {
      const locId = loan.source_location_id || selectedLeafHotspot.id;
      await returnLentComponent(loan.id, locId);
      const comps = await getHotspotComponents(selectedLeafHotspot.id);
      setLeafComponents(comps);
      const remaining = await getActiveLoansForHotspotTree(selectedLeafHotspot.id);
      setActiveLeafLoans(remaining);
    } catch (err: any) {
      console.error(err);
      alert("Failed to return component: " + err.message);
    } finally {
      setIsReturningHotspotLoan(false);
    }
  }, [selectedLeafHotspot]);

  // Spatial Notes State
  const [spatialNotes, setSpatialNotes] = useState<ResolvedSpatialNote[]>([]);
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<SpatialNote | null>(null);
  const [newNoteTarget, setNewNoteTarget] = useState<{
    x: number;
    y: number;
    hotspotId?: string | null;
    componentId?: string | null;
  } | null>(null);

  const loadSpatialNotes = useCallback(async (photoId: string) => {
    try {
      const notes = await getSpatialNotesForPhoto(photoId);
      setSpatialNotes(notes);
    } catch (err) {
      console.error("Failed to load spatial notes:", err);
    }
  }, []);

  const handleSaveSpatialNote = async (noteData: Omit<SpatialNote, 'id' | 'created_at' | 'updated_at'>) => {
    try {
      if (editingNote) {
        await updateSpatialNote(editingNote.id, noteData);
      } else {
        await createSpatialNote({
          ...noteData,
          photo_id: activePhotoId || null
        });
      }
      setIsNoteModalOpen(false);
      setEditingNote(null);
      setNewNoteTarget(null);
      if (activePhotoId) {
        await loadSpatialNotes(activePhotoId);
      }
    } catch (err) {
      console.error("Failed to save spatial note:", err);
    }
  };

  const handleDeleteSpatialNote = async (noteId: string) => {
    try {
      await deleteSpatialNote(noteId);
      setSpatialNotes(prev => prev.filter(n => n.id !== noteId));
      if (editingNote?.id === noteId) {
        setIsNoteModalOpen(false);
        setEditingNote(null);
      }
    } catch (err) {
      console.error("Failed to delete spatial note:", err);
    }
  };

  const handleMoveSpatialNote = async (noteId: string, x: number, y: number) => {
    // Optimistic update
    setSpatialNotes(prev => prev.map(n => n.id === noteId ? { ...n, x, y } : n));
    try {
      await updateSpatialNote(noteId, { x, y });
    } catch (err) {
      console.error("Failed to move note:", err);
      if (activePhotoId) loadSpatialNotes(activePhotoId);
    }
  };

  const handleNoteDropOnCanvas = (x: number, y: number, hotspotId?: string | null, componentId?: string | null) => {
    setNewNoteTarget({ x, y, hotspotId, componentId });
    setEditingNote(null);
    setIsNoteModalOpen(true);
  };

  const handleOpenCreateNote = () => {
    setNewNoteTarget({ x: 0.5, y: 0.5, hotspotId: selectedLeafHotspot?.id || null });
    setEditingNote(null);
    setIsNoteModalOpen(true);
  };

  useEffect(() => {
    getInventory().then(setAllInventory).catch(console.error);
    return () => {
      if (leafDebounceTimerRef.current) {
        clearTimeout(leafDebounceTimerRef.current);
      }
      if (pendingLeafUpdatesRef.current) {
        const task = pendingLeafUpdatesRef.current;
        pendingLeafUpdatesRef.current = null;
        updateHotspotComponents(task.hotspotId, task.updates).catch(console.error);
      }
    };
  }, []);
  // We'll highlight the specific hotspot if locating
  const [highlightedHotspotId, setHighlightedHotspotId] = useState<string | null>(null);
  const isLocatingRef = useRef<string | null>(null);
  const activeHighlightedHotspotId = highlightedHotspotId || selectedLeafHotspot?.id || null;

  useEffect(() => {
    loadRoomData();
  }, [roomId, locateHotspotId]);

  useEffect(() => {
    if (activePhotoId) {
      loadHotspots(activePhotoId);
      loadSpatialNotes(activePhotoId);
    } else {
      setHotspots([]);
      setSpatialNotes([]);
    }
    setHotspotSearchFilter("");
    if (isLocatingRef.current) {
      isLocatingRef.current = null;
    } else {
      setHighlightedHotspotId(null);
    }
    setIsExtendedHotspotsView(false);
  }, [activePhotoId, loadSpatialNotes]);

  const loadRoomData = async () => {
    setLoading(true);
    try {
      const room = await getRoom(roomId);
      setRoomName(room.name);

      const allPhotos = await getPhotosForRoom(roomId);
      setPhotos(allPhotos);
      
      if (locateHotspotId) {
        isLocatingRef.current = locateHotspotId;

        // 1. Fetch the target hotspot
        const targetHs = await getHotspotById(locateHotspotId);

        // 2. Compute path of photos to target hotspot
        const path = await getFullHotspotPath(locateHotspotId);
        const photoNodes = path.filter(p => p.type === 'photo');

        let targetPhotoId = targetHs?.photo_id || (photoNodes.length > 0 ? photoNodes[photoNodes.length - 1].id : null);

        if (photoNodes.length > 0) {
          setBreadcrumbChain(photoNodes.map(p => ({ id: p.id, label: p.label })));
          if (targetPhotoId) setActivePhotoId(targetPhotoId);
        } else if (targetPhotoId) {
          const ph = allPhotos.find(p => p.id === targetPhotoId);
          if (ph) {
            setBreadcrumbChain([{ id: ph.id, label: ph.label || 'View' }]);
            setActivePhotoId(ph.id);
          }
        }

        // 3. Load hotspots for this photo immediately
        if (targetPhotoId) {
          const photoHotspots = await getHotspotsForPhoto(targetPhotoId);
          setHotspots(photoHotspots);
        }

        // 4. Highlight the target hotspot
        setHighlightedHotspotId(locateHotspotId);

        // 5. If it's a leaf hotspot (compartment), open the compartment drawer and fetch its components and archived projects
        if (targetHs && targetHs.is_leaf) {
          setSelectedLeafHotspot(targetHs);
          setIsAddingComponent(false);
          setSearchQuery("");
          try {
            const [comps, inv, projs] = await Promise.all([
              getHotspotComponents(targetHs.id),
              getInventory(),
              getProjectsForHotspot(targetHs.id).catch(() => [])
            ]);
            setLeafComponents(comps);
            setAllInventory(inv);
            setLeafProjects(projs);
            if (comps.length === 0 && projs.length === 0) {
              setIsAddingComponent(true);
            }
          } catch (err) {
            console.error("Failed to load components for located hotspot:", err);
          }
        }
      } else {
        // If we don't have an active photo, set it to the first root photo
        if (!activePhotoId && allPhotos.length > 0) {
          const rootPhotos = allPhotos.filter(p => p.parent_hotspot_id === null);
          if (rootPhotos.length > 0) {
            setActivePhotoId(rootPhotos[0].id);
            setBreadcrumbChain([{ id: rootPhotos[0].id, label: rootPhotos[0].label || 'Root' }]);
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadHotspots = async (photoId: string) => {
    try {
      const hs = await getHotspotsForPhoto(photoId);
      setHotspots(hs);
    } catch (err) {
      console.error(err);
    }
  };

  const handleUploadRootPhoto = async (file: File) => {
    setUploading(true);
    try {
      const orderIndex = rootPhotos.length;
      const newPhoto = await uploadPhotoAndCreate(file, roomId, null, `View ${orderIndex + 1}`, orderIndex);
      setPhotos(prev => [...prev, newPhoto]);
      if (!activePhotoId) {
        setActivePhotoId(newPhoto.id);
        setBreadcrumbChain([{ id: newPhoto.id, label: newPhoto.label || 'View' }]);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to upload photo");
    } finally {
      setUploading(false);
    }
  };

  const handleHotspotCreated = async (shapePoints: { x: number; y: number }[], label: string, isLeaf: boolean) => {
    if (!activePhotoId) return;
    try {
      const newHotspot = await createHotspot(activePhotoId, label, shapePoints, isLeaf);
      setHotspots(prev => [...prev, newHotspot]);
      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'create_hotspot',
        description: `Create hotspot "${newHotspot.label}"`,
        data: {
          createdHotspotId: newHotspot.id,
          photoId: activePhotoId,
          createdHotspot: JSON.parse(JSON.stringify(newHotspot))
        }
      });
    } catch (err) {
      console.error(err);
      alert("Failed to save hotspot");
    }
  };

  const handleUpdateHotspotDetails = async (hotspotId: string, newLabel: string, newIsLeaf: boolean) => {
    const existing = hotspots.find(h => h.id === hotspotId);
    try {
      await updateHotspot(hotspotId, {
        label: newLabel,
        is_leaf: newIsLeaf
      });

      // Keep child photo label synchronized if this is a drilldown hotspot
      if (existing?.child_photo_id) {
        try {
          await updatePhotoLabel(existing.child_photo_id, newLabel);
          setPhotos(prev => prev.map(p => p.id === existing.child_photo_id ? { ...p, label: newLabel } : p));
        } catch (childErr) {
          console.warn("Failed to sync child photo label:", childErr);
        }
      }
      
      if (existing) {
        pushUndoAction({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          type: 'update_hotspot_details',
          description: `Edit hotspot "${newLabel}"`,
          data: {
            hotspotId,
            photoId: existing.photo_id,
            previousHotspot: JSON.parse(JSON.stringify(existing))
          }
        });
      }

      setHotspots(prev => prev.map(h => h.id === hotspotId ? { ...h, label: newLabel, is_leaf: newIsLeaf } : h));

      // If this hotspot was open in the leaf side drawer
      if (selectedLeafHotspot?.id === hotspotId) {
        if (newIsLeaf) {
          setSelectedLeafHotspot(prev => prev ? { ...prev, label: newLabel, is_leaf: true } : null);
        } else {
          // Converted from leaf to drilldown! Close leaf drawer and prompt for child upload
          setSelectedLeafHotspot(null);
          setPendingChildUpload({ ...selectedLeafHotspot, label: newLabel, is_leaf: false });
        }
      }

      // If this hotspot was pending child photo upload
      if (pendingChildUpload?.id === hotspotId) {
        if (!newIsLeaf) {
          setPendingChildUpload(prev => prev ? { ...prev, label: newLabel, is_leaf: false } : null);
        } else {
          // Converted from drilldown to leaf! Close upload card and open leaf components drawer
          const updatedLeaf = { ...pendingChildUpload, label: newLabel, is_leaf: true };
          setPendingChildUpload(null);
          handleHotspotClick(updatedLeaf);
        }
      }

      setEditingHotspot(null);
    } catch (err) {
      console.error("Failed to update hotspot:", err);
      alert("Failed to update hotspot details");
    }
  };

  const getImageDimensions = (urlOrBlob: string): Promise<{ width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = reject;
      img.src = urlOrBlob;
    });
  };

  const handleStartReshape = (hotspot: SpatialHotspot) => {
    setReshapingHotspot(hotspot);
    setIsEditing(true);
    setEditingHotspot(null);
  };

  const handleConfirmReshape = async (hotspotId: string, newPoints: { x: number; y: number }[]) => {
    const target = hotspots.find(h => h.id === hotspotId) || reshapingHotspot;
    const previousShapePoints = target?.shape_points
      ? JSON.parse(JSON.stringify(target.shape_points))
      : [];
    try {
      await updateHotspot(hotspotId, { shape_points: newPoints });
      setHotspots(prev => prev.map(h => h.id === hotspotId ? { ...h, shape_points: newPoints } : h));
      if (selectedLeafHotspot?.id === hotspotId) {
        setSelectedLeafHotspot(prev => prev ? { ...prev, shape_points: newPoints } : null);
      }
      if (target) {
        pushUndoAction({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          type: 'reshape_hotspot',
          description: `Reshape hotspot "${target.label}"`,
          data: {
            hotspotId,
            photoId: target.photo_id,
            previousShapePoints
          }
        });
      }
      setReshapingHotspot(null);
    } catch (err) {
      console.error("Failed to reshape hotspot:", err);
      alert("Failed to save new hotspot shape");
    }
  };

  const handleCancelReshape = () => {
    setReshapingHotspot(null);
  };

  const handleStartMoveHotspot = (hotspot: SpatialHotspot) => {
    setTargetMoveHotspot(hotspot);
    setEditingHotspot(null);
    setShowHotspotsList(false);
    setSelectedLeafHotspot(null);
  };

  const handleSelectMoveDestination = async (destinationPhoto: SpatialPhoto) => {
    if (!targetMoveHotspot) return;
    const sourcePhotoId = activePhotoId || targetMoveHotspot.photo_id;
    const sourceBreadcrumbChain = JSON.parse(JSON.stringify(breadcrumbChain));

    setActiveMoveSession({
      hotspot: targetMoveHotspot,
      sourcePhotoId,
      sourceBreadcrumbChain
    });
    setTargetMoveHotspot(null);

    // Navigate into destination photo
    setIsEditing(true);
    setReshapingHotspot(null);
    setSelectedLeafHotspot(null);
    setHighlightedHotspotId(null);
    setPendingChildUpload(null);
    setShowHotspotsList(false);
    setInsertIntermediateTarget(null);

    // Ensure destination photo is in local photos array (supports cross-room or newly loaded views)
    setPhotos(prev => {
      if (prev.some(p => p.id === destinationPhoto.id)) return prev;
      return [...prev, destinationPhoto];
    });

    setActivePhotoId(destinationPhoto.id);

    if (destinationPhoto.parent_hotspot_id) {
      try {
        const path = await getFullHotspotPath(destinationPhoto.parent_hotspot_id);
        const photoNodes = path.filter(p => p.type === 'photo');
        setBreadcrumbChain([
          ...photoNodes.map(p => ({ id: p.id, label: p.label })),
          { id: destinationPhoto.id, label: destinationPhoto.label || 'View' }
        ]);
      } catch {
        setBreadcrumbChain(prev => [
          ...prev.slice(0, 1),
          { id: destinationPhoto.id, label: destinationPhoto.label || 'View' }
        ]);
      }
    } else {
      setBreadcrumbChain([{ id: destinationPhoto.id, label: destinationPhoto.label || 'Root' }]);
    }
  };

  const handleConfirmMoveHotspot = async (hotspotId: string, newPoints: { x: number; y: number }[]) => {
    if (!activeMoveSession || !activePhotoId) return;
    const { hotspot, sourcePhotoId, sourceBreadcrumbChain } = activeMoveSession;
    const targetPhotoId = activePhotoId;
    const targetBreadcrumbChain = JSON.parse(JSON.stringify(breadcrumbChain));

    try {
      await moveSpatialHotspot({
        hotspotId,
        newPhotoId: targetPhotoId,
        newShapePoints: newPoints
      });

      // 1. Record undo action
      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'move_hotspot',
        description: `Move hotspot "${hotspot.label}"`,
        data: {
          hotspotId,
          sourcePhotoId,
          targetPhotoId,
          previousShapePoints: hotspot.shape_points || [],
          newShapePoints: newPoints,
          previousBreadcrumbChain: sourceBreadcrumbChain,
          targetBreadcrumbChain,
          hotspotLabel: hotspot.label
        }
      });

      // 2. Add moved hotspot to active photo's local hotspots
      const movedHotspot: SpatialHotspot = {
        ...hotspot,
        photo_id: targetPhotoId,
        shape_points: newPoints
      };
      setHotspots(prev => [...prev.filter(h => h.id !== hotspotId), movedHotspot]);

      // 3. Clear active move session
      setActiveMoveSession(null);

      setReplaceImageNotice(`Moved "${hotspot.label}" to this view! All child views and components preserved.`);
      setTimeout(() => setReplaceImageNotice(null), 6000);
    } catch (err: any) {
      console.error("Failed to move hotspot:", err);
      alert(err.message || "Failed to move hotspot");
    }
  };

  const handleCancelMoveHotspot = () => {
    if (!activeMoveSession) return;
    const { sourcePhotoId, sourceBreadcrumbChain } = activeMoveSession;
    setActivePhotoId(sourcePhotoId);
    setBreadcrumbChain(sourceBreadcrumbChain);
    setActiveMoveSession(null);
  };

  const handleBatchUpdateHotspots = async (updates: { id: string; shape_points: { x: number; y: number }[] }[]) => {
    const previousHotspots = updates.map(u => {
      const existing = hotspots.find(h => h.id === u.id);
      return {
        id: u.id,
        shape_points: existing?.shape_points
          ? JSON.parse(JSON.stringify(existing.shape_points))
          : []
      };
    });
    try {
      await batchUpdateHotspotPoints(updates);
      const updateMap = new Map(updates.map(u => [u.id, u.shape_points]));
      setHotspots(prev => prev.map(h => updateMap.has(h.id) ? { ...h, shape_points: updateMap.get(h.id)! } : h));
      if (selectedLeafHotspot && updateMap.has(selectedLeafHotspot.id)) {
        setSelectedLeafHotspot(prev => prev ? { ...prev, shape_points: updateMap.get(selectedLeafHotspot.id)! } : null);
      }
      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'batch_update_hotspots',
        description: `Adjust ${updates.length} hotspots`,
        data: {
          photoId: activePhotoId || '',
          previousHotspots
        }
      });
    } catch (err) {
      console.error("Failed to batch update hotspots:", err);
      alert("Failed to save adjusted hotspot positions");
    }
  };

  const handleReplaceImageFile = async (file: File) => {
    const currentActivePhoto = photos.find(p => p.id === activePhotoId) || activePhoto;
    if (!activePhotoId || !currentActivePhoto) return;
    setReplacingImage(true);
    const previousImageUrl = currentActivePhoto.image_url;
    const previousHotspots = JSON.parse(JSON.stringify(hotspots));
    try {
      // 1. Measure dimensions of old and new images to determine if framing is preserved
      let oldDims = { width: 1, height: 1 };
      try {
        oldDims = await getImageDimensions(currentActivePhoto.image_url);
      } catch (err) {
        console.warn("Could not determine old image dimensions", err);
      }

      const objectUrl = URL.createObjectURL(file);
      let newDims = { width: 1, height: 1 };
      try {
        newDims = await getImageDimensions(objectUrl);
      } catch (err) {
        console.warn("Could not determine new image dimensions", err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }

      const oldAspect = oldDims.width / (oldDims.height || 1);
      const newAspect = newDims.width / (newDims.height || 1);
      const aspectDelta = Math.abs(oldAspect - newAspect) / (oldAspect || 1);
      const isSameFraming = aspectDelta < 0.04; // Proportional scaling when framing is genuinely the same

      // Clamp normalized coordinates within [0.005, 0.995] to prevent edge overflows.
      // For changed/cropped aspect ratios, preserve normalized coordinates directly (no blind distortion/scaling)
      // and provide the Adjust Hotspots workflow for manual correction.
      const clampedUpdates: { id: string; shape_points: { x: number; y: number }[] }[] = [];
      let hadClamping = false;

      for (const hs of hotspots) {
        if (hs.shape_points && hs.shape_points.length > 0) {
          let changed = false;
          const newPts = hs.shape_points.map(pt => {
            const cx = Math.max(0.005, Math.min(0.995, pt.x));
            const cy = Math.max(0.005, Math.min(0.995, pt.y));
            if (cx !== pt.x || cy !== pt.y) changed = true;
            return { x: cx, y: cy };
          });
          if (changed) hadClamping = true;
          clampedUpdates.push({ id: hs.id, shape_points: newPts });
        }
      }

      // 2. Upload image and update spatial_photos table (Supabase & Dexie)
      // All hotspot IDs, component links, and child photos remain 100% intact!
      const newImageUrl = await replaceSpatialPhoto(activePhotoId, file);

      // 3. Persist clamped points if any
      if (hadClamping && clampedUpdates.length > 0) {
        await batchUpdateHotspotPoints(clampedUpdates);
        const updateMap = new Map(clampedUpdates.map(u => [u.id, u.shape_points]));
        setHotspots(prev => prev.map(h => updateMap.has(h.id) ? { ...h, shape_points: updateMap.get(h.id)! } : h));
      }

      // 4. Update local photos state with the new image URL
      setPhotos(prev => prev.map(p => p.id === activePhotoId ? { ...p, image_url: newImageUrl } : p));

      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'replace_photo_image',
        description: `Replace image on "${currentActivePhoto.label || 'View'}"`,
        data: {
          photoId: activePhotoId,
          previousImageUrl,
          previousHotspots
        }
      });

      if (!isSameFraming) {
        setReplaceImageNotice(
          "Image replaced! Because the aspect ratio changed, hotspots were kept at their normalized positions. You can use the 'Adjust Hotspots' tool in Edit mode to adjust them collectively if needed."
        );
      } else {
        setReplaceImageNotice("Image replaced successfully! All hotspots and assignments preserved.");
      }
      setTimeout(() => setReplaceImageNotice(null), 8000);
    } catch (err) {
      console.error("Failed to replace image:", err);
      alert("Failed to replace image. Please try again.");
    } finally {
      setReplacingImage(false);
    }
  };

  const [pendingChildUpload, setPendingChildUpload] = useState<SpatialHotspot | null>(null);

  const handleChildUpload = async (file: File) => {
    if (!pendingChildUpload) return;
    setUploading(true);
    try {
      const newPhoto = await uploadPhotoAndCreate(file, roomId, pendingChildUpload.id, pendingChildUpload.label);
      setPhotos(prev => [...prev, newPhoto]);
      
      // Update local hotspot child_photo_id
      setHotspots(prev => prev.map(h => h.id === pendingChildUpload.id ? { ...h, child_photo_id: newPhoto.id } : h));
      setPendingChildUpload(null);
      
      // Auto navigate into it
      navigateToDrilldown(pendingChildUpload, newPhoto.id);
    } catch (err) {
      console.error(err);
      alert("Failed to upload child photo");
    } finally {
      setUploading(false);
    }
  };

  const handleOpenInsertIntermediate = (parentHotspot: SpatialHotspot) => {
    // Find child photo
    const childPhoto = photos.find(p => p.id === parentHotspot.child_photo_id || p.parent_hotspot_id === parentHotspot.id);
    if (!childPhoto) {
      alert("Child view for this hotspot could not be found.");
      return;
    }
    setInsertIntermediateTarget({ parentHotspot, childPhoto });
    setEditingHotspot(null);
    setShowHotspotsList(false);
  };

  const handleOpenInsertIntermediateFromChild = async () => {
    if (!activePhoto || !activePhoto.parent_hotspot_id) return;
    try {
      const parentHs = await getHotspotById(activePhoto.parent_hotspot_id);
      if (parentHs) {
        setInsertIntermediateTarget({ parentHotspot: parentHs, childPhoto: activePhoto });
      } else {
        alert("Parent hotspot for this view could not be found.");
      }
    } catch (err) {
      console.error("Failed to find parent hotspot:", err);
      alert("Failed to locate parent hotspot.");
    }
  };

  const handleExecuteInsertIntermediate = async (data: { file: File; photoLabel: string; hotspotLabel: string }) => {
    if (!insertIntermediateTarget) return;
    const { parentHotspot, childPhoto } = insertIntermediateTarget;
    const prevActiveId = activePhotoId || parentHotspot.photo_id;
    const prevBreadcrumbs = JSON.parse(JSON.stringify(breadcrumbChain));
    const prevParentHotspot = JSON.parse(JSON.stringify(parentHotspot));
    const prevChildPhoto = JSON.parse(JSON.stringify(childPhoto));

    setIsInsertingIntermediate(true);
    try {
      const { newPhoto, newHotspot } = await insertIntermediateSpatialPhoto({
        roomId,
        parentHotspotId: parentHotspot.id,
        childPhotoId: childPhoto.id,
        file: data.file,
        photoLabel: data.photoLabel,
        hotspotLabel: data.hotspotLabel
      });

      // 1. Update photos state: add newPhoto and update childPhoto's parent_hotspot_id
      setPhotos(prev => [
        ...prev.map(p => p.id === childPhoto.id ? { ...p, parent_hotspot_id: newHotspot.id } : p),
        newPhoto
      ]);

      // 2. Update hotspots state: update parentHotspot's child_photo_id
      setHotspots(prev => prev.map(h => h.id === parentHotspot.id ? { ...h, child_photo_id: newPhoto.id } : h));

      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'insert_intermediate_photo',
        description: `Insert view "${newPhoto.label}"`,
        data: {
          parentHotspotId: parentHotspot.id,
          intermediatePhotoId: newPhoto.id,
          intermediateHotspotId: newHotspot.id,
          childPhotoId: childPhoto.id,
          previousActivePhotoId: prevActiveId,
          previousBreadcrumbChain: prevBreadcrumbs,
          previousParentHotspot: prevParentHotspot,
          previousChildPhoto: prevChildPhoto
        }
      });

      // 3. Close modal
      setInsertIntermediateTarget(null);

      // 4. Navigate into the new intermediate photo
      const path = await getFullHotspotPath(newHotspot.id);
      const photoNodes = path.filter(p => p.type === 'photo');
      if (photoNodes.length > 0) {
        setBreadcrumbChain(photoNodes.map(p => ({ id: p.id, label: p.label })));
      } else {
        setBreadcrumbChain(prev => [...prev.slice(0, -1), { id: newPhoto.id, label: newPhoto.label || 'View' }]);
      }
      setActivePhotoId(newPhoto.id);
      setHighlightedHotspotId(newHotspot.id);
      setIsEditing(true);

      setReplaceImageNotice(
        `Intermediate view "${newPhoto.label}" created! Hotspot "${newHotspot.label}" connects to "${childPhoto.label}". You can resize or adjust it.`
      );
      setTimeout(() => setReplaceImageNotice(null), 8000);
    } catch (err: any) {
      console.error("Failed to insert intermediate view:", err);
      alert(err.message || "Failed to insert intermediate view");
    } finally {
      setIsInsertingIntermediate(false);
    }
  };

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0 || isUndoing) return;
    setIsUndoing(true);
    const action = undoStack[undoStack.length - 1];
    try {
      switch (action.type) {
        case 'insert_intermediate_photo': {
          const {
            parentHotspotId,
            intermediatePhotoId,
            intermediateHotspotId,
            childPhotoId,
            previousActivePhotoId,
            previousBreadcrumbChain
          } = action.data;

          await undoInsertIntermediateSpatialPhoto({
            parentHotspotId,
            intermediatePhotoId,
            intermediateHotspotId,
            childPhotoId
          });

          setPhotos(prev =>
            prev
              .filter(p => p.id !== intermediatePhotoId)
              .map(p => (p.id === childPhotoId ? { ...p, parent_hotspot_id: parentHotspotId } : p))
          );

          setHotspots(prev =>
            prev
              .filter(h => h.id !== intermediateHotspotId)
              .map(h => (h.id === parentHotspotId ? { ...h, child_photo_id: childPhotoId } : h))
          );

          setActivePhotoId(previousActivePhotoId);
          setBreadcrumbChain(previousBreadcrumbChain);
          setHighlightedHotspotId(null);
          break;
        }

        case 'replace_photo_image': {
          const { photoId, previousImageUrl, previousHotspots } = action.data;
          const hotspotUpdates = previousHotspots.map(h => ({
            id: h.id,
            shape_points: h.shape_points || []
          }));

          await undoReplaceSpatialPhoto({
            photoId,
            previousImageUrl,
            previousHotspotsUpdates: hotspotUpdates
          });

          setPhotos(prev => prev.map(p => (p.id === photoId ? { ...p, image_url: previousImageUrl } : p)));
          if (activePhotoId === photoId) {
            setHotspots(previousHotspots);
          }
          break;
        }

        case 'create_hotspot': {
          const { createdHotspotId } = action.data;
          await deleteHotspot(createdHotspotId);
          setHotspots(prev => prev.filter(h => h.id !== createdHotspotId));
          if (selectedLeafHotspot?.id === createdHotspotId) {
            setSelectedLeafHotspot(null);
          }
          break;
        }

        case 'reshape_hotspot': {
          const { hotspotId, previousShapePoints } = action.data;
          await updateHotspot(hotspotId, { shape_points: previousShapePoints });
          setHotspots(prev =>
            prev.map(h => (h.id === hotspotId ? { ...h, shape_points: previousShapePoints } : h))
          );
          if (selectedLeafHotspot?.id === hotspotId) {
            setSelectedLeafHotspot(prev => (prev ? { ...prev, shape_points: previousShapePoints } : null));
          }
          break;
        }

        case 'batch_update_hotspots': {
          const { previousHotspots } = action.data;
          await batchUpdateHotspotPoints(previousHotspots);
          const updateMap = new Map(previousHotspots.map(u => [u.id, u.shape_points]));
          setHotspots(prev =>
            prev.map(h => (updateMap.has(h.id) ? { ...h, shape_points: updateMap.get(h.id)! } : h))
          );
          if (selectedLeafHotspot && updateMap.has(selectedLeafHotspot.id)) {
            setSelectedLeafHotspot(prev =>
              prev ? { ...prev, shape_points: updateMap.get(selectedLeafHotspot.id)! } : null
            );
          }
          break;
        }

        case 'update_hotspot_details': {
          const { hotspotId, previousHotspot } = action.data;
          await updateHotspot(hotspotId, {
            label: previousHotspot.label,
            is_leaf: previousHotspot.is_leaf
          });
          if (previousHotspot.child_photo_id) {
            await updatePhotoLabel(previousHotspot.child_photo_id, previousHotspot.label);
            setPhotos(prev => prev.map(p => p.id === previousHotspot.child_photo_id ? { ...p, label: previousHotspot.label } : p));
          }
          setHotspots(prev =>
            prev.map(h =>
              h.id === hotspotId
                ? { ...h, label: previousHotspot.label, is_leaf: previousHotspot.is_leaf }
                : h
            )
          );
          if (selectedLeafHotspot?.id === hotspotId) {
            setSelectedLeafHotspot(prev =>
              prev ? { ...prev, label: previousHotspot.label, is_leaf: previousHotspot.is_leaf } : null
            );
          }
          break;
        }

        case 'update_photo_label': {
          const { photoId, parentHotspotId, previousLabel, previousParentHotspotLabel } = action.data;
          await updatePhotoLabel(photoId, previousLabel);
          if (parentHotspotId && previousParentHotspotLabel) {
            try {
              await updateHotspot(parentHotspotId, { label: previousParentHotspotLabel });
              setHotspots(prev => prev.map(h => h.id === parentHotspotId ? { ...h, label: previousParentHotspotLabel } : h));
            } catch (pErr) {
              console.warn("Failed to revert parent hotspot label:", pErr);
            }
          }
          setPhotos(prev => prev.map(p => (p.id === photoId ? { ...p, label: previousLabel } : p)));
          setBreadcrumbChain(prev => {
            const newChain = [...prev];
            if (newChain.length > 0 && newChain[newChain.length - 1].id === photoId) {
              newChain[newChain.length - 1].label = previousLabel;
            }
            return newChain;
          });
          break;
        }

        case 'reorder_photos': {
          const { previousPhotoOrders } = action.data;
          await reorderSpatialPhotos(previousPhotoOrders);
          setPhotos(prev => {
            const orderMap = new Map(previousPhotoOrders.map(p => [p.id, p.order_index]));
            return prev.map(p => (orderMap.has(p.id) ? { ...p, order_index: orderMap.get(p.id)! } : p));
          });
          break;
        }

        case 'delete_hotspot': {
          const { deletedHotspot, deletedComponentLocations } = action.data;
          await restoreDeletedHotspot(deletedHotspot, deletedComponentLocations);
          setHotspots(prev => [...prev, deletedHotspot]);
          break;
        }

        case 'delete_photo': {
          const { photoTree, parentHotspotId, previousActivePhotoId, previousBreadcrumbChain } = action.data;
          await restoreDeletedSpatialPhotoTree(photoTree, parentHotspotId);

          const refreshedPhotos = await getPhotosForRoom(roomId);
          setPhotos(refreshedPhotos);

          if (parentHotspotId) {
            setHotspots(prev => prev.map(h => h.id === parentHotspotId ? { ...h, child_photo_id: action.data.photoId } : h));
          }

          if (previousActivePhotoId) {
            setActivePhotoId(previousActivePhotoId);
            setBreadcrumbChain(previousBreadcrumbChain);
            await loadHotspots(previousActivePhotoId);
          }
          break;
        }

        case 'move_hotspot': {
          const { hotspotId, sourcePhotoId, targetPhotoId, previousShapePoints, previousBreadcrumbChain } = action.data;
          await moveSpatialHotspot({
            hotspotId,
            newPhotoId: sourcePhotoId,
            newShapePoints: previousShapePoints
          });

          if (activePhotoId === targetPhotoId) {
            setHotspots(prev => prev.filter(h => h.id !== hotspotId));
          }

          const currentRoomPhotos = await getPhotosForRoom(roomId);
          setPhotos(currentRoomPhotos);

          setActivePhotoId(sourcePhotoId);
          setBreadcrumbChain(previousBreadcrumbChain);
          await loadHotspots(sourcePhotoId);
          break;
        }
      }

      setUndoStack(prev => prev.slice(0, -1));
      setReplaceImageNotice(`Undid: ${action.description}`);
      setTimeout(() => setReplaceImageNotice(null), 5000);
    } catch (err: any) {
      console.error("Undo failed:", err);
      // Ensure the undo stack is never permanently stuck on an unexecutable or invalidated action
      setUndoStack(prev => prev.slice(0, -1));
      setReplaceImageNotice(`Could not undo "${action.description}" (target may have been deleted or modified). Action skipped.`);
      setTimeout(() => setReplaceImageNotice(null), 6000);
    } finally {
      setIsUndoing(false);
    }
  }, [undoStack, isUndoing, activePhotoId, selectedLeafHotspot, roomId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo]);

  const resetViewInteractionState = () => {
    setIsEditing(false);
    setReshapingHotspot(null);
    setSelectedLeafHotspot(null);
    setHighlightedHotspotId(null);
    setPendingChildUpload(null);
    setShowHotspotsList(false);
    setInsertIntermediateTarget(null);

    if (typeof document !== 'undefined') {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        mainEl.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const navigateToDrilldown = (hotspot: SpatialHotspot, childPhotoId: string) => {
    const childPhoto = photos.find(p => p.id === childPhotoId);
    const targetLabel = childPhoto?.label || hotspot.label;
    setBreadcrumbChain(prev => [...prev, { id: childPhotoId, label: targetLabel }]);
    setActivePhotoId(childPhotoId);
    resetViewInteractionState();
  };

  const handleHotspotClick = async (hotspot: SpatialHotspot) => {
    if (hotspot.is_leaf) {
      setSelectedLeafHotspot(hotspot);
      setHighlightedHotspotId(hotspot.id);
      setIsAddingComponent(false);
      setSearchQuery("");
      try {
        const [comps, inv, projs] = await Promise.all([
          getHotspotComponents(hotspot.id),
          getInventory(),
          getProjectsForHotspot(hotspot.id).catch(() => [])
        ]);
        setLeafComponents(comps);
        setAllInventory(inv);
        setLeafProjects(projs);
        if (comps.length === 0 && projs.length === 0) {
          setIsAddingComponent(true);
        }
      } catch (err) {
        console.error(err);
      }
    } else {
      if (hotspot.child_photo_id) {
        navigateToDrilldown(hotspot, hotspot.child_photo_id);
      } else {
        setPendingChildUpload(hotspot);
      }
    }
  };

  const handleBreadcrumbClick = (index: number) => {
    const target = breadcrumbChain[index];
    if (!target) return;
    setActivePhotoId(target.id);
    setBreadcrumbChain(prev => prev.slice(0, index + 1));
    resetViewInteractionState();
  };

  const leafSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingLeafUpdatesRef = useRef<{ hotspotId: string; updates: { component_id: string; quantity: number }[] } | null>(null);
  const leafDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleUpdateLeafComponents = (newComps: any[]) => {
    if (!selectedLeafHotspot) return;
    const targetHotspotId = selectedLeafHotspot.id;
    setLeafComponents(newComps);

    const updates = newComps.map(c => ({ component_id: c.component_id, quantity: c.quantity }));
    pendingLeafUpdatesRef.current = { hotspotId: targetHotspotId, updates };

    if (leafDebounceTimerRef.current) {
      clearTimeout(leafDebounceTimerRef.current);
    }

    leafDebounceTimerRef.current = setTimeout(() => {
      if (!pendingLeafUpdatesRef.current) return;
      const currentTask = pendingLeafUpdatesRef.current;

      leafSyncQueueRef.current = leafSyncQueueRef.current.then(async () => {
        try {
          await updateHotspotComponents(currentTask.hotspotId, currentTask.updates);
          if (activePhotoId) {
            loadSpatialNotes(activePhotoId);
          }
        } catch (err) {
          console.error("Failed to sync hotspot components:", err);
        }
      }).catch(err => {
        console.error("Leaf sync queue error:", err);
      });
    }, 120);
  };

  const rootPhotos = photos
    .filter(p => p.parent_hotspot_id === null)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime());

  // Views drag and drop reordering state
  const isDraggingRef = useRef(false);
  const [draggedPhotoId, setDraggedPhotoId] = useState<string | null>(null);
  const [dragOverState, setDragOverState] = useState<{ id: string; position: 'before' | 'after' } | null>(null);

  const handleReorderViews = async (newOrderedRootPhotos: SpatialPhoto[]) => {
    const previousPhotoOrders = rootPhotos.map(p => ({ id: p.id, order_index: p.order_index }));
    const previousPhotosList = JSON.parse(JSON.stringify(rootPhotos));

    // 1. Assign sequential order_index
    const updatedRootPhotos = newOrderedRootPhotos.map((photo, index) => ({
      ...photo,
      order_index: index,
    }));

    // 2. Optimistically update state
    setPhotos(prev => {
      const childPhotos = prev.filter(p => p.parent_hotspot_id !== null);
      return [...updatedRootPhotos, ...childPhotos];
    });

    // 3. Atomically persist to Supabase & Dexie
    try {
      const updates = updatedRootPhotos.map(p => ({
        id: p.id,
        order_index: p.order_index,
      }));
      await reorderSpatialPhotos(updates);
      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'reorder_photos',
        description: 'Reorder views',
        data: {
          previousPhotoOrders,
          previousPhotosList
        }
      });
    } catch (err) {
      console.error("Failed to persist view order:", err);
      // Re-fetch to restore state if persistence failed
      try {
        const refreshed = await getPhotosForRoom(roomId);
        setPhotos(refreshed);
      } catch {}
    }
  };

  const handleDragStart = (e: React.DragEvent, photoId: string) => {
    isDraggingRef.current = true;
    setDraggedPhotoId(photoId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", photoId);
  };

  const handleDragOver = (e: React.DragEvent, targetPhoto: SpatialPhoto) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!draggedPhotoId || draggedPhotoId === targetPhoto.id) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const isDesktop = window.innerWidth >= 1024;
    let position: 'before' | 'after';
    if (isDesktop) {
      const midY = rect.top + rect.height / 2;
      position = e.clientY < midY ? 'before' : 'after';
    } else {
      const midX = rect.left + rect.width / 2;
      position = e.clientX < midX ? 'before' : 'after';
    }

    if (!dragOverState || dragOverState.id !== targetPhoto.id || dragOverState.position !== position) {
      setDragOverState({ id: targetPhoto.id, position });
    }
  };

  const handleDragLeave = (e: React.DragEvent, targetPhotoId: string) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      if (dragOverState?.id === targetPhotoId) {
        setDragOverState(null);
      }
    }
  };

  const handleDrop = async (e: React.DragEvent, targetPhoto: SpatialPhoto) => {
    e.preventDefault();
    const sourceId = draggedPhotoId || e.dataTransfer.getData("text/plain");
    const dropState = dragOverState;

    setDraggedPhotoId(null);
    setDragOverState(null);
    setTimeout(() => {
      isDraggingRef.current = false;
    }, 100);

    if (!sourceId || sourceId === targetPhoto.id) return;

    const currentList = [...rootPhotos];
    const sourceIndex = currentList.findIndex(p => p.id === sourceId);
    if (sourceIndex === -1) return;

    const [movedItem] = currentList.splice(sourceIndex, 1);
    const targetIndex = currentList.findIndex(p => p.id === targetPhoto.id);
    if (targetIndex === -1) return;

    const insertIndex = dropState?.position === 'after' ? targetIndex + 1 : targetIndex;
    currentList.splice(insertIndex, 0, movedItem);

    await handleReorderViews(currentList);
  };

  const handleDragEnd = () => {
    setDraggedPhotoId(null);
    setDragOverState(null);
    setTimeout(() => {
      isDraggingRef.current = false;
    }, 100);
  };

  const handleMoveView = async (photoId: string, direction: -1 | 1) => {
    const currentList = [...rootPhotos];
    const index = currentList.findIndex(p => p.id === photoId);
    if (index === -1) return;
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= currentList.length) return;

    const [item] = currentList.splice(index, 1);
    currentList.splice(newIndex, 0, item);
    await handleReorderViews(currentList);
  };

  const handleSavePhotoLabel = async () => {
    if (!activePhotoId || !editingLabel.trim()) {
      setIsEditingPhotoLabel(false);
      return;
    }
    
    const newLabel = editingLabel.trim();
    const previousLabel = breadcrumbChain[breadcrumbChain.length - 1]?.label || activePhoto?.label || 'View';
    if (newLabel === previousLabel) {
      setIsEditingPhotoLabel(false);
      return;
    }
    try {
      await updatePhotoLabel(activePhotoId, newLabel);

      // Keep parent hotspot label synchronized if this is a child view
      let previousParentHotspotLabel: string | null = null;
      if (activePhoto?.parent_hotspot_id) {
        try {
          const parentHs = hotspots.find(h => h.id === activePhoto.parent_hotspot_id) || await getHotspotById(activePhoto.parent_hotspot_id);
          if (parentHs) {
            previousParentHotspotLabel = parentHs.label;
            await updateHotspot(activePhoto.parent_hotspot_id, { label: newLabel });
            setHotspots(prev => prev.map(h => h.id === activePhoto.parent_hotspot_id ? { ...h, label: newLabel } : h));
          }
        } catch (hsErr) {
          console.warn("Could not sync parent hotspot label:", hsErr);
        }
      }

      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'update_photo_label',
        description: `Rename view to "${newLabel}"`,
        data: {
          photoId: activePhotoId,
          parentHotspotId: activePhoto?.parent_hotspot_id || null,
          previousLabel,
          previousParentHotspotLabel
        }
      });
      
      // Update local state
      setPhotos(prev => prev.map(p => p.id === activePhotoId ? { ...p, label: newLabel } : p));
      
      // Update breadcrumb
      setBreadcrumbChain(prev => {
        const newChain = [...prev];
        if (newChain.length > 0) {
          newChain[newChain.length - 1].label = newLabel;
        }
        return newChain;
      });
      
    } catch (err) {
      console.error(err);
      alert("Failed to update perspective name");
    } finally {
      setIsEditingPhotoLabel(false);
    }
  };

  const handleSaveRoomName = async () => {
    if (!editingRoomName.trim()) {
      setIsEditingRoomName(false);
      return;
    }
    const newName = editingRoomName.trim();
    try {
      await updateRoom(roomId, newName);
      setRoomName(newName);
    } catch (err) {
      console.error(err);
      alert("Failed to update room name");
    } finally {
      setIsEditingRoomName(false);
    }
  };

  const handleDeleteRoomAction = async () => {
    if (!confirm(`Are you sure you want to delete the room "${roomName}"? This will recursively delete all views, hotspots, and remove components stored within it.`)) return;
    try {
      await deleteRoom(roomId);
      router.push('/rooms');
    } catch (err) {
      console.error("Failed to delete room", err);
      alert("Failed to delete room");
    }
  };

  const handleDeletePhoto = async () => {
    if (!activePhotoId) return;
    if (!confirm("Are you sure you want to delete this view? This will recursively delete all child views, hotspots, and remove components stored within them.")) return;
    try {
      const targetPhoto = photos.find(p => p.id === activePhotoId);
      const parentHotspotId = targetPhoto?.parent_hotspot_id || null;
      const prevActiveId = activePhotoId;
      const prevBreadcrumbs = JSON.parse(JSON.stringify(breadcrumbChain));

      // 1. Serialize entire sub-tree before deleting to allow full atomic restoration
      const photoTree = await serializeSpatialPhotoTree(activePhotoId);

      // 2. Perform deletion
      await deleteSpatialPhoto(activePhotoId);

      // 3. Push to undo stack
      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'delete_photo',
        description: `Delete view "${targetPhoto?.label || 'View'}"`,
        data: {
          photoId: activePhotoId,
          photoTree,
          parentHotspotId,
          previousActivePhotoId: prevActiveId,
          previousBreadcrumbChain: prevBreadcrumbs,
        }
      });

      // 4. Reset active photo to root or clear it, loadRoomData does this well.
      setActivePhotoId(null);
      setBreadcrumbChain([]);
      loadRoomData();
    } catch (err) {
      console.error(err);
      alert("Failed to delete view");
    }
  };

  const handleDeleteHotspot = async (hotspot: SpatialHotspot) => {
    if (!isOnline) {
      alert("You must be online to delete hotspots.");
      return;
    }

    const warningMsg = hotspot.is_leaf
      ? `Are you sure you want to delete the hotspot "${hotspot.label}"?\nAny components or personal items stored in this location will be unassigned from it.`
      : `Are you sure you want to delete the hotspot "${hotspot.label}"?\nThis hotspot opens into deeper storage views. Deleting it will permanently delete all child photos, nested hotspots, and remove stored items.`;

    if (!confirm(warningMsg)) return;

    try {
      // Serialize component assignments before deletion
      let serializedComps: { component_id: string; quantity: number }[] = [];
      try {
        const comps = await getHotspotComponents(hotspot.id);
        if (comps && Array.isArray(comps)) {
          serializedComps = comps.map((c: any) => ({ component_id: c.component_id, quantity: c.quantity }));
        }
      } catch (cErr) {
        console.warn("Could not serialize hotspot component locations before delete:", cErr);
      }

      await deleteHotspot(hotspot.id);

      pushUndoAction({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        type: 'delete_hotspot',
        description: `Delete hotspot "${hotspot.label}"`,
        data: {
          deletedHotspot: JSON.parse(JSON.stringify(hotspot)),
          deletedComponentLocations: serializedComps
        }
      });
      
      if (selectedLeafHotspot?.id === hotspot.id) {
        setSelectedLeafHotspot(null);
      }
      
      setHotspots(prev => prev.filter(h => h.id !== hotspot.id));
      loadRoomData();
    } catch (err) {
      console.error("Failed to delete hotspot:", err);
      alert("Failed to delete hotspot. Please try again.");
    }
  };

  if (loading) return <div className="text-brand-text-muted">Loading room map...</div>;

  return (
    <div className="flex flex-col min-h-full pb-8">
      {/* Top Header */}
      <div className="mb-6 flex justify-between items-start">
        <div>
          <div className="flex items-center text-[10px] tracking-widest text-brand-text-muted uppercase mb-2 group/room">
            {isEditingRoomName ? (
              <input
                 type="text"
                 value={editingRoomName}
                 onChange={e => setEditingRoomName(e.target.value)}
                 onBlur={handleSaveRoomName}
                 onKeyDown={e => e.key === 'Enter' && handleSaveRoomName()}
                 className="bg-transparent border-b border-brand-accent focus:outline-none min-w-[150px] text-white"
                 autoFocus
              />
            ) : (
              <>
                <Link href="/rooms" className="hover:text-brand-accent transition-colors" data-tooltip="Back to Spatial Map">
                  {roomName.length > 20 ? roomName.slice(0, 20) + '...' : roomName}
                </Link>
                {isOnline && (
                  <div className="opacity-0 group-hover/room:opacity-100 flex items-center transition-opacity ml-2 gap-1">
                    <button onClick={() => { setEditingRoomName(roomName); setIsEditingRoomName(true); }} className="hover:text-white" data-tooltip="Rename Room">
                      <Edit2 className="h-3 w-3" />
                    </button>
                    <button onClick={handleDeleteRoomAction} className="text-red-500/50 hover:text-red-500" data-tooltip="Delete Room" data-tooltip-variant="danger">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </>
            )}
            
            {breadcrumbChain.map((bc, idx) => (
              <span key={bc.id} className="flex items-center ml-2">
                <ChevronRight className="h-3 w-3 mr-2 text-brand-text-muted" />
                <button 
                  type="button"
                  onClick={() => handleBreadcrumbClick(idx)}
                  className={`hover:text-brand-accent transition-colors ${idx === breadcrumbChain.length - 1 ? 'text-brand-accent font-bold' : 'text-brand-text'}`}
                  data-tooltip={`Jump to ${bc.label}`}
                >
                  {bc.label}
                </button>
              </span>
            ))}
          </div>
          <h1 className="font-serif text-3xl font-bold text-white mb-1 group flex items-center h-10">
            {isEditingPhotoLabel ? (
              <input
                 type="text"
                 value={editingLabel}
                 onChange={e => setEditingLabel(e.target.value)}
                 onBlur={handleSavePhotoLabel}
                 onKeyDown={e => e.key === 'Enter' && handleSavePhotoLabel()}
                 className="bg-transparent border-b border-brand-accent focus:outline-none min-w-[200px]"
                 autoFocus
              />
            ) : (
              <>
                {breadcrumbChain[breadcrumbChain.length - 1]?.label || 'Storage Array'}
                {activePhoto && (
                  <button onClick={() => {
                    setEditingLabel(breadcrumbChain[breadcrumbChain.length - 1]?.label || 'View');
                    setIsEditingPhotoLabel(true);
                  }} className="ml-3 opacity-0 group-hover:opacity-100 text-brand-text-muted hover:text-white transition-opacity" data-tooltip="Rename view">
                    <Edit2 className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
          </h1>
          <p className="text-sm text-brand-text-muted">
            Interactive schematic of the primary electronics workbench and cabinetry.
          </p>
        </div>
        
        {activePhoto && !pendingChildUpload && (
          <div className="flex items-center gap-3">
            {/* Extendable Hotspots on this View Menu */}
            {isEditing && isOnline && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowHotspotsList(!showHotspotsList)}
                  className={`flex items-center px-3 py-2 text-xs font-bold uppercase tracking-widest border transition-all ${
                    showHotspotsList
                      ? 'bg-brand-accent/20 border-brand-accent text-brand-accent'
                      : 'bg-[#1a1816] border-[#332f2a] text-brand-text hover:border-[#4a443c] hover:text-white'
                  }`}
                  data-tooltip="View and manage hotspots on this view"
                >
                  <MapPin className="h-3.5 w-3.5 mr-1.5 text-brand-accent" />
                  <span>Hotspots ({hotspots.length})</span>
                  <ChevronDown className={`h-3.5 w-3.5 ml-1.5 transition-transform duration-200 ${showHotspotsList ? 'rotate-180 text-brand-accent' : 'text-brand-text-muted'}`} />
                </button>

                {showHotspotsList && (
                  <>
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowHotspotsList(false)} 
                    />
                    <div className="absolute right-0 top-full mt-2 w-[22rem] sm:w-[26rem] max-w-[calc(100vw-1.5rem)] bg-[#1a1816] border border-[#332f2a] rounded-lg shadow-2xl z-50 overflow-hidden flex flex-col max-h-[30rem] animate-fadeIn">
                      <div className="flex items-center justify-between p-3.5 border-b border-[#332f2a] bg-black/40 shrink-0">
                        <div>
                          <div className="text-xs font-bold text-white uppercase tracking-wider">Hotspots on this View</div>
                          <div className="text-[10px] text-brand-text-muted mt-0.5">Click card to highlight on map • Use actions below</div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 bg-[#252320] border border-[#332f2a] text-brand-text-muted rounded-full font-mono">
                          {hotspots.length}
                        </span>
                      </div>

                      <div className="p-3 overflow-y-auto themed-scrollbar overflow-x-hidden space-y-2.5">
                        {hotspots.length === 0 ? (
                          <div className="text-xs text-brand-text-muted text-center py-6 border border-dashed border-[#332f2a] rounded p-4">
                            No hotspots marked on this view yet. Use the Freehand or Polygon tools on the canvas to trace one.
                          </div>
                        ) : (
                          hotspots.map((hs) => {
                            const isHsHighlighted = highlightedHotspotId === hs.id;
                            return (
                              <div 
                                key={hs.id} 
                                onClick={() => {
                                  setHighlightedHotspotId(prev => prev === hs.id ? null : hs.id);
                                }}
                                className={`flex flex-col p-2.5 border rounded-lg transition-all cursor-pointer group ${
                                  isHsHighlighted
                                    ? 'bg-brand-accent/20 border-brand-accent shadow-[0_0_14px_rgba(188,115,83,0.35)] ring-1 ring-brand-accent'
                                    : 'bg-black/40 border-[#332f2a] hover:border-[#4a443c] hover:bg-black/60'
                                }`}
                                data-tooltip="Click to highlight and locate on the map"
                              >
                                {/* Top Row: Icon, Label, and Badges */}
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className={`p-1.5 rounded shrink-0 transition-colors ${
                                      isHsHighlighted ? 'bg-brand-accent text-white' : 'bg-[#252320] text-brand-text-muted group-hover:text-white'
                                    }`}>
                                      <MapPin className="h-3.5 w-3.5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className={`text-xs sm:text-sm font-bold truncate transition-colors ${
                                        isHsHighlighted ? 'text-white' : 'text-white/90 group-hover:text-brand-accent'
                                      }`}>
                                        {hs.label || "Unnamed Hotspot"}
                                      </div>
                                      <div className="text-[10px] text-brand-text-muted tracking-wider uppercase flex items-center gap-1.5 mt-0.5">
                                        <span>{hs.is_leaf ? "Storage Location" : "Opens into Storage"}</span>
                                      </div>
                                    </div>
                                  </div>

                                  {isHsHighlighted && (
                                    <span className="text-[9px] font-bold text-brand-accent font-mono tracking-normal bg-brand-accent/20 border border-brand-accent/40 px-1.5 py-0.5 rounded shrink-0">
                                      HIGHLIGHTED
                                    </span>
                                  )}
                                </div>

                                {/* Bottom Row: Action Buttons */}
                                <div className="mt-2 pt-2 border-t border-[#2a2723] flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setShowHotspotsList(false);
                                      handleStartMoveHotspot(hs);
                                    }}
                                    className="flex-1 min-w-[65px] flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-purple-300 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 rounded transition-colors"
                                    data-tooltip={`Move "${hs.label}" and its contents to another view`}
                                  >
                                    <ArrowRightLeft className="h-3 w-3 shrink-0" />
                                    <span>Move</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setShowHotspotsList(false);
                                      handleStartReshape(hs);
                                    }}
                                    className="flex-1 min-w-[70px] flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 rounded transition-colors"
                                    data-tooltip={`Redraw boundary shape for "${hs.label}"`}
                                  >
                                    <Crop className="h-3 w-3 shrink-0" />
                                    <span>Redraw</span>
                                  </button>

                                  {!hs.is_leaf && hs.child_photo_id && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenInsertIntermediate(hs);
                                      }}
                                      className="flex-1 min-w-[85px] flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded transition-colors"
                                      data-tooltip={`Insert an intermediate view between "${hs.label}" and its child view`}
                                    >
                                      <Layers className="h-3 w-3 shrink-0" />
                                      <span>Insert Step</span>
                                    </button>
                                  )}

                                  {!hs.child_photo_id && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingHotspot(hs);
                                      }}
                                      className="flex-1 min-w-[60px] flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-brand-accent bg-brand-accent/10 hover:bg-brand-accent/20 border border-brand-accent/30 rounded transition-colors"
                                      data-tooltip="Edit hotspot name and storage type"
                                    >
                                      <Edit2 className="h-3 w-3 shrink-0" />
                                      <span>Edit</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteHotspot(hs);
                                    }}
                                    className="flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded transition-colors"
                                    data-tooltip={`Delete hotspot "${hs.label}"`}
                                    data-tooltip-variant="danger"
                                  >
                                    <Trash2 className="h-3 w-3 shrink-0" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {isEditing && isOnline && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowViewOptionsMenu(!showViewOptionsMenu);
                    setShowHotspotsList(false);
                  }}
                  className={`flex items-center px-3 py-2 text-xs font-bold uppercase tracking-widest border transition-all ${
                    showViewOptionsMenu
                      ? 'bg-brand-accent/20 border-brand-accent text-brand-accent'
                      : 'bg-[#1a1816] border-[#332f2a] text-brand-text hover:border-[#4a443c] hover:text-white'
                  }`}
                  data-tooltip="View options and management actions"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5 text-brand-accent" />
                  <span>View Options</span>
                  <ChevronDown className={`h-3.5 w-3.5 ml-1.5 transition-transform duration-200 ${showViewOptionsMenu ? 'rotate-180 text-brand-accent' : 'text-brand-text-muted'}`} />
                </button>

                {/* Persistent Hidden File Input for Replace Image (always in DOM so onChange fires reliably) */}
                <input
                  ref={replaceFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleReplaceImageFile(e.target.files[0]);
                    }
                    e.target.value = '';
                  }}
                />

                {showViewOptionsMenu && (
                  <>
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowViewOptionsMenu(false)} 
                    />
                    <div className="absolute right-0 top-full mt-2 w-64 bg-[#1a1816] border border-[#332f2a] rounded-lg shadow-2xl z-50 overflow-hidden py-1 animate-fadeIn">
                      <div className="px-3.5 py-2 border-b border-[#332f2a] bg-black/40">
                        <div className="text-[10px] font-bold text-brand-text-muted uppercase tracking-wider">
                          View Settings & Actions
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          replaceFileInputRef.current?.click();
                          setShowViewOptionsMenu(false);
                        }}
                        disabled={replacingImage}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-brand-text hover:text-white hover:bg-white/5 text-left transition-colors group"
                        data-tooltip="Replace this view's background image (preserves all hotspots & items)"
                      >
                        {replacingImage ? (
                          <RefreshCw className="h-4 w-4 text-amber-400 animate-spin shrink-0" />
                        ) : (
                          <ImageIcon className="h-4 w-4 text-amber-400 shrink-0 group-hover:scale-110 transition-transform" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-white/90 group-hover:text-white">Replace Image</div>
                          <div className="text-[10px] text-brand-text-muted truncate">Preserves hotspots & items</div>
                        </div>
                      </button>

                      {activePhoto?.parent_hotspot_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowViewOptionsMenu(false);
                            handleOpenInsertIntermediateFromChild();
                          }}
                          disabled={replacingImage}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-brand-text hover:text-white hover:bg-white/5 text-left transition-colors group"
                          data-tooltip="Insert an intermediate view above this view"
                        >
                          <Layers className="h-4 w-4 text-amber-300 shrink-0 group-hover:scale-110 transition-transform" />
                          <div className="min-w-0">
                            <div className="font-semibold text-white/90 group-hover:text-white">Insert View Above</div>
                            <div className="text-[10px] text-brand-text-muted truncate">Add step between parent & view</div>
                          </div>
                        </button>
                      )}

                      <div className="h-px bg-[#332f2a] my-1" />

                      <button
                        type="button"
                        onClick={() => {
                          setShowViewOptionsMenu(false);
                          handleDeletePhoto();
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 text-left transition-colors group"
                        data-tooltip="Delete View"
                        data-tooltip-variant="danger"
                      >
                        <Trash2 className="h-4 w-4 text-red-400 shrink-0 group-hover:scale-110 transition-transform" />
                        <div className="min-w-0">
                          <div className="font-semibold">Delete View</div>
                          <div className="text-[10px] text-red-400/70 truncate">Delete view and sub-views</div>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {/* Multi-Select Hotspots Button */}
            <button
              type="button"
              onClick={() => {
                const nextMode = !isMultiSelectMode;
                setIsMultiSelectMode(nextMode);
                if (!nextMode && selectedHotspotIds.size > 0) {
                  setSelectedHotspotIds(new Set());
                }
              }}
              className={`flex items-center px-3.5 py-2 text-xs font-bold uppercase tracking-widest border transition-all ${
                isMultiSelectMode || selectedHotspotIds.size > 0
                  ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                  : 'bg-[#1a1816] border-[#332f2a] text-brand-text hover:border-[#4a443c] hover:text-white'
              }`}
              data-tooltip={isMultiSelectMode ? "Exit multi-select mode" : "Select multiple hotspots in this view (Shift+click also works)"}
            >
              <CheckSquare className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
              <span>{isMultiSelectMode ? "Selecting..." : "Select Hotspots"}</span>
              {selectedHotspotIds.size > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 bg-amber-500 text-black font-black rounded-full text-[10px] leading-none">
                  {selectedHotspotIds.size}
                </span>
              )}
            </button>

            {/* Undo Button */}
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0 || isUndoing}
              className="flex items-center px-3.5 py-2 text-xs font-bold uppercase tracking-widest border transition-all bg-[#1a1816] border-[#332f2a] text-brand-text hover:border-[#4a443c] hover:text-white disabled:opacity-30 disabled:pointer-events-none"
              data-tooltip={
                undoStack.length > 0
                  ? `Undo: ${undoStack[undoStack.length - 1].description} (Ctrl+Z)`
                  : "Nothing to undo (Ctrl+Z)"
              }
            >
              <RotateCcw className={`h-3.5 w-3.5 mr-1.5 ${isUndoing ? 'animate-spin' : ''}`} />
              <span>Undo</span>
              {undoStack.length > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 bg-brand-accent/20 text-brand-accent rounded text-[10px] font-mono leading-none">
                  {undoStack.length}
                </span>
              )}
            </button>

            <button 
              onClick={() => {
                if (!isEditing) {
                  setSelectedLeafHotspot(null);
                } else {
                  setShowHotspotsList(false);
                  setShowViewOptionsMenu(false);
                  setReshapingHotspot(null);
                }
                setIsEditing(!isEditing);
              }}
              className={`flex items-center px-4 py-2 text-xs font-bold uppercase tracking-widest border transition-colors ${
                isEditing 
                  ? 'bg-brand-accent border-brand-accent text-white' 
                  : 'bg-[#1a1816] border-[#332f2a] text-brand-text hover:border-[#4a443c]'
              }`}
            >
              {isEditing ? 'Done Editing' : (
                <><Edit2 className="h-3 w-3 mr-2" /> Edit Map</>
              )}
            </button>
          </div>
        )}
      </div>

      {replaceImageNotice && (
        <div className="mb-4 p-3 bg-brand-accent/20 border border-brand-accent/50 rounded-lg text-xs text-brand-text flex items-center justify-between gap-3 shadow-lg animate-fadeIn">
          <span>{replaceImageNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {undoStack.length > 0 && !isUndoing && (
              <button
                type="button"
                onClick={handleUndo}
                className="flex items-center gap-1 px-2.5 py-1 bg-brand-accent hover:bg-brand-accent/80 text-white font-bold rounded shadow transition-colors text-[11px]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Undo</span>
              </button>
            )}
            <button 
              type="button" 
              onClick={() => setReplaceImageNotice(null)} 
              className="text-brand-text-muted hover:text-white p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {pendingChildUpload && (
        <div className="mb-6 p-4 bg-brand-accent/10 border border-brand-accent/30 rounded-lg text-sm text-brand-text">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="font-medium">Please upload the inside photo for <strong>{pendingChildUpload.label}</strong></p>
            <button
              type="button"
              onClick={() => setEditingHotspot(pendingChildUpload)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-[#1a1816] hover:bg-[#252320] text-brand-accent hover:text-white border border-[#332f2a] rounded transition-colors"
              data-tooltip="Edit hotspot name and storage type"
            >
              <Edit2 className="h-3.5 w-3.5" />
              <span>Edit Hotspot</span>
            </button>
          </div>
          <ImageUploadDropzone onUpload={handleChildUpload} isUploading={uploading} label="Upload Drill-down Photo" />
          <button 
            className="mt-3 text-brand-text-muted hover:text-white underline text-xs"
            onClick={() => setPendingChildUpload(null)}
          >
            Cancel upload
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row flex-1 gap-4 lg:gap-8 relative items-start">
        {/* Views Thumbnails */}
        <div className="w-full lg:w-64 shrink-0 flex flex-row lg:flex-col gap-4 overflow-x-auto lg:overflow-y-auto pb-2 lg:pr-2 lg:pb-4 hide-scrollbar lg:sticky lg:top-4 lg:max-h-[calc(100vh-6rem)]">
          <div className="text-[10px] tracking-widest text-brand-text-muted uppercase font-medium">
            Views
          </div>
          {rootPhotos.map((p, index) => {
            const isSelected = breadcrumbChain[0]?.id === p.id;
            const isDragging = draggedPhotoId === p.id;
            const isOverBefore = dragOverState?.id === p.id && dragOverState.position === 'before';
            const isOverAfter = dragOverState?.id === p.id && dragOverState.position === 'after';

            return (
              <div
                key={p.id}
                draggable
                onDragStart={e => handleDragStart(e, p.id)}
                onDragOver={e => handleDragOver(e, p)}
                onDragLeave={e => handleDragLeave(e, p.id)}
                onDrop={e => handleDrop(e, p)}
                onDragEnd={handleDragEnd}
                className={`group relative h-24 w-36 lg:h-32 lg:w-full shrink-0 rounded overflow-hidden border-2 transition-all cursor-grab active:cursor-grabbing select-none ${
                  isSelected 
                    ? 'border-brand-accent opacity-100 shadow-[0_0_12px_rgba(217,119,6,0.25)]' 
                    : 'border-transparent opacity-60 hover:opacity-100'
                } ${isDragging ? 'opacity-30 scale-95 border-dashed border-brand-accent/60' : ''}`}
              >
                {/* Visual Drop Indicators */}
                {isOverBefore && (
                  <div className="absolute inset-x-0 top-0 h-1.5 lg:h-1.5 bg-brand-accent shadow-[0_0_8px_rgba(217,119,6,1)] z-30 pointer-events-none" />
                )}
                {isOverAfter && (
                  <div className="absolute inset-x-0 bottom-0 h-1.5 lg:h-1.5 bg-brand-accent shadow-[0_0_8px_rgba(217,119,6,1)] z-30 pointer-events-none" />
                )}

                {/* Card Button / Click Action */}
                <button
                  type="button"
                  onClick={() => {
                    if (isDraggingRef.current) return;
                    setActivePhotoId(p.id);
                    setBreadcrumbChain([{ id: p.id, label: p.label || 'View' }]);
                    resetViewInteractionState();
                  }}
                  className="w-full h-full text-left relative focus:outline-none"
                  data-tooltip={`View: ${p.label || 'View'} (Drag to reorder)`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image_url} alt={p.label || ''} className="w-full h-full object-cover pointer-events-none" />
                  
                  {/* Bottom gradient & label */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-2 text-left flex justify-between items-end pointer-events-none">
                    <span className="text-[10px] font-bold text-white tracking-wider truncate">{p.label}</span>
                    <span className="text-[9px] text-brand-text-muted font-mono ml-1">#{index + 1}</span>
                  </div>
                </button>

                {/* Drag Grip Handle */}
                <div 
                  className="absolute top-1.5 left-1.5 p-1 bg-black/60 backdrop-blur-xs rounded text-white/60 hover:text-white pointer-events-none transition-opacity opacity-70 group-hover:opacity-100" 
                  data-tooltip="Drag to reorder"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </div>

                {/* Quick accessible reorder buttons on hover / focus */}
                <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-20">
                  {index > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveView(p.id, -1);
                      }}
                      className="p-1 bg-black/75 hover:bg-brand-accent rounded text-white/80 hover:text-white transition-colors"
                      data-tooltip="Move view backward / up"
                    >
                      <ChevronUp className="h-3 w-3 hidden lg:block" />
                      <ChevronLeft className="h-3 w-3 lg:hidden" />
                    </button>
                  )}
                  {index < rootPhotos.length - 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveView(p.id, 1);
                      }}
                      className="p-1 bg-black/75 hover:bg-brand-accent rounded text-white/80 hover:text-white transition-colors"
                      data-tooltip="Move view forward / down"
                    >
                      <ChevronDown className="h-3 w-3 hidden lg:block" />
                      <ChevronRight className="h-3 w-3 lg:hidden" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          
          {isOnline && (
            <div className="mt-2 lg:mt-2 shrink-0 h-24 w-36 lg:h-auto lg:w-full flex items-center justify-center">
              <label className="flex flex-col lg:flex-row items-center justify-center gap-2 w-full h-full lg:p-3 border border-dashed border-[#332f2a] rounded text-brand-text-muted hover:text-white hover:border-brand-accent cursor-pointer transition-colors bg-black/20 hover:bg-black/40">
                {uploading ? <span className="text-[10px] lg:text-xs">Uploading...</span> : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span className="text-[10px] lg:text-xs uppercase tracking-widest font-bold text-center">Add View</span>
                  </>
                )}
                <input type="file" className="hidden" accept="image/*" onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleUploadRootPhoto(e.target.files[0]);
                  }
                }} disabled={uploading} />
              </label>
            </div>
          )}
        </div>

        {/* Main Column */}
        <div className="flex-1 w-full min-w-0 flex flex-col gap-4">
          {/* Main Canvas Area */}
          <div className="w-full bg-black/40 rounded-lg border border-[#332f2a] overflow-auto relative">
            {replacingImage && (
              <div className="absolute inset-0 z-30 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
                <RefreshCw className="h-8 w-8 text-amber-400 animate-spin" />
                <span className="text-xs font-bold uppercase tracking-widest text-white">Replacing image & preserving hotspots...</span>
              </div>
            )}
            {activePhoto ? (
              <HotspotCanvas 
                key={`${activePhoto.id}-${activePhoto.image_url}`}
                imageUrl={activePhoto.image_url} 
                hotspots={hotspots}
                isEditing={isEditing}
                highlightedHotspotId={activeHighlightedHotspotId}
                reshapingHotspot={reshapingHotspot}
                movingHotspot={activeMoveSession ? { hotspot: activeMoveSession.hotspot, sourcePhotoId: activeMoveSession.sourcePhotoId } : null}
                onCancelEdit={() => {
                  setIsEditing(false);
                  setReshapingHotspot(null);
                  setActiveMoveSession(null);
                }}
                onHotspotCreated={handleHotspotCreated}
                onHotspotClick={handleHotspotClick}
                onHotspotDelete={handleDeleteHotspot}
                onHotspotEdit={setEditingHotspot}
                onConfirmReshape={handleConfirmReshape}
                onCancelReshape={handleCancelReshape}
                onConfirmMoveHotspot={handleConfirmMoveHotspot}
                onCancelMoveHotspot={handleCancelMoveHotspot}
                onBatchUpdateHotspots={handleBatchUpdateHotspots}
                onUndo={handleUndo}
                canUndo={undoStack.length > 0 && !isUndoing}
                notes={spatialNotes}
                onNoteDrop={handleNoteDropOnCanvas}
                onNoteClick={(note) => {
                  setEditingNote(note);
                  setIsNoteModalOpen(true);
                }}
                onNoteMove={handleMoveSpatialNote}
                onNoteDelete={handleDeleteSpatialNote}
                onOpenCreateNote={handleOpenCreateNote}
                selectedHotspotIds={selectedHotspotIds}
                isMultiSelectMode={isMultiSelectMode}
                onToggleSelectHotspot={handleToggleSelectHotspot}
              />
            ) : (
              <div className="flex items-center justify-center h-full text-brand-text-muted flex-col p-8">
                <p className="mb-4 text-center">No views uploaded for this room yet.</p>
                {!uploading && (
                  <div className="w-72">
                    <ImageUploadDropzone onUpload={handleUploadRootPhoto} isUploading={uploading} label="Upload First Photo" />
                  </div>
                )}
              </div>
            )}

            {/* Floating Batch Hotspot Action Bar */}
            {selectedHotspotIds.size > 0 && (
              <div className="sticky bottom-3 inset-x-3 z-30 mx-3 mb-3 p-3 bg-[#181512]/95 border border-amber-500/60 backdrop-blur-md rounded-lg shadow-2xl animate-fadeIn">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse" />
                      <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                        {selectedHotspotIds.size} {selectedHotspotIds.size === 1 ? "Hotspot" : "Hotspots"} Selected
                      </span>
                    </div>

                    {batchHotspotSummary && (
                      <div className="flex items-center gap-2 text-xs text-brand-text-muted border-l border-[#332f2a] pl-3">
                        <span>{batchHotspotSummary.totalComponents} unique item{batchHotspotSummary.totalComponents === 1 ? "" : "s"}</span>
                        <span>•</span>
                        <span className="text-white font-medium">{batchHotspotSummary.totalUnits} total unit{batchHotspotSummary.totalUnits === 1 ? "" : "s"}</span>
                      </div>
                    )}

                    <div className="hidden md:flex items-center gap-1.5 overflow-x-auto max-w-[280px] py-0.5">
                      {Array.from(selectedHotspotIds).map((id) => {
                        const hs = hotspots.find((h) => h.id === id);
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[11px] whitespace-nowrap"
                          >
                            {hs?.label || "Hotspot"}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleSelectHotspot({ id } as SpatialHotspot);
                              }}
                              className="hover:text-white"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {selectedHotspotIds.size < hotspots.length && (
                      <button
                        type="button"
                        onClick={handleSelectAllHotspotsInView}
                        className="px-2.5 py-1 text-xs text-brand-text-muted hover:text-white bg-white/5 hover:bg-white/10 rounded transition-colors"
                      >
                        Select All ({hotspots.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleClearSelectedHotspots}
                      className="px-2.5 py-1 text-xs text-brand-text-muted hover:text-white hover:bg-white/5 rounded transition-colors"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setLendTargetHotspotIds(Array.from(selectedHotspotIds))}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold uppercase tracking-wider rounded transition-colors shadow-lg shadow-amber-500/20"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>Lend Selected Hotspots</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Available Hotspots on this Selected View */}
          {activePhoto && (
            <div className="w-full bg-[#161412] rounded-lg border border-[#332f2a] p-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-3 border-b border-[#2d2924]">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded bg-brand-accent/15 text-brand-accent border border-brand-accent/25">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-serif text-base font-bold text-white tracking-wide flex items-center gap-2">
                      <span>Hotspots on {breadcrumbChain[breadcrumbChain.length - 1]?.label || activePhoto.label || 'View'}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#252320] border border-[#332f2a] text-brand-text-muted">
                        {hotspots.length}
                      </span>
                    </h3>
                    <p className="text-[11px] text-brand-text-muted">
                      Click any hotspot name to locate and inspect its contents
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {hotspots.filter(h => !hotspotSearchFilter || h.label.toLowerCase().includes(hotspotSearchFilter.toLowerCase())).length > 8 && (
                    <button
                      type="button"
                      onClick={() => setIsExtendedHotspotsView(prev => !prev)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded border transition-all shrink-0 ${
                        isExtendedHotspotsView
                          ? 'bg-brand-accent/20 border-brand-accent text-brand-accent shadow-sm'
                          : 'bg-[#141311] border-[#332f2a] hover:border-[#4a443c] text-brand-text hover:text-white'
                      }`}
                      data-tooltip={isExtendedHotspotsView ? "Collapse to 8 hotspots" : "Extend view to 16 hotspots (scrollable)"}
                    >
                      {isExtendedHotspotsView ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5 text-brand-accent" />
                          <span>Show 8</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5 text-brand-accent" />
                          <span>Extend to 16</span>
                        </>
                      )}
                    </button>
                  )}

                  {hotspots.length > 3 && (
                    <div className="relative w-full sm:w-52">
                      <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-brand-text-muted" />
                      <input
                        type="text"
                        value={hotspotSearchFilter}
                        onChange={(e) => setHotspotSearchFilter(e.target.value)}
                        placeholder="Filter hotspots..."
                        className="w-full bg-[#0d0c0b] border border-[#332f2a] rounded pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-brand-text-muted focus:border-brand-accent focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>

              {(() => {
                // 1. Filter and Alphanumeric Sort (natural numeric ordering first)
                const filteredSortedHotspots = [...hotspots]
                  .filter(h => !hotspotSearchFilter || h.label.toLowerCase().includes(hotspotSearchFilter.toLowerCase()))
                  .sort((a, b) => (a.label || '').localeCompare(b.label || '', undefined, { numeric: true, sensitivity: 'base' }));

                if (filteredSortedHotspots.length === 0) {
                  return (
                    <div className="text-center py-6 text-xs text-brand-text-muted border border-dashed border-[#2d2924] rounded-md p-4 bg-black/20">
                      {hotspots.length === 0 ? (
                        <>
                          <MapPin className="h-5 w-5 mx-auto mb-1.5 text-brand-text-muted/60" />
                          <span>No hotspots created on this view yet.</span>
                          {isEditing && (
                            <span className="block mt-1 text-brand-accent/80">Use Polygon, Rectangle, or Freehand above to trace a storage region.</span>
                          )}
                        </>
                      ) : (
                        <span>No hotspots match &quot;{hotspotSearchFilter}&quot;</span>
                      )}
                    </div>
                  );
                }

                // 2. Limit display to 8 items by default, or 16 when extended
                const displayLimit = isExtendedHotspotsView ? 16 : 8;
                const displayedHotspots = filteredSortedHotspots.slice(0, displayLimit);

                return (
                  <div className="space-y-3">
                    <div 
                      onMouseLeave={() => setHighlightedHotspotId(null)}
                      className={`grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5 ${
                        isExtendedHotspotsView ? 'max-h-[320px] overflow-y-auto pr-1.5' : ''
                      }`}
                    >
                      {displayedHotspots.map((hs) => {
                        const isHovered = highlightedHotspotId === hs.id;
                        const isSelectedLeaf = selectedLeafHotspot?.id === hs.id;
                        const isMultiSelected = selectedHotspotIds.has(hs.id);

                        return (
                          <div
                            key={hs.id}
                            onClick={(e) => {
                              if (isMultiSelectMode || e.shiftKey || e.ctrlKey) {
                                e.stopPropagation();
                                handleToggleSelectHotspot(hs);
                                return;
                              }
                              setHighlightedHotspotId(hs.id);
                              handleHotspotClick(hs);
                            }}
                            onMouseEnter={() => setHighlightedHotspotId(hs.id)}
                            onMouseLeave={() => setHighlightedHotspotId(null)}
                            className={`p-3 rounded border transition-all cursor-pointer group flex flex-col justify-between w-full min-w-0 ${
                              isMultiSelected
                                ? 'bg-amber-500/15 border-amber-500/80 shadow-[0_0_12px_rgba(245,158,11,0.25)] ring-1 ring-amber-500/50'
                                : isHovered
                                  ? 'bg-brand-accent/20 border-brand-accent shadow-[0_0_12px_rgba(188,115,83,0.3)] ring-1 ring-brand-accent'
                                  : isSelectedLeaf
                                    ? 'bg-[#1f1d1a] border-[#4a443c] ring-1 ring-white/10'
                                    : 'bg-[#1a1816]/70 border-[#2d2924] hover:border-[#4a443c] hover:bg-[#1a1816]'
                            }`}
                            data-tooltip={
                              isMultiSelectMode
                                ? `${isMultiSelected ? 'Deselect' : 'Select'} "${hs.label}"`
                                : hs.is_leaf ? `Open contents for "${hs.label}"` : `Drill down into "${hs.label}"`
                            }
                          >
                            <div className="flex items-center justify-between gap-2.5 w-full min-w-0">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleSelectHotspot(hs);
                                  }}
                                  className={`p-1 -ml-1 rounded transition-colors shrink-0 ${
                                    isMultiSelected
                                      ? 'text-amber-400 hover:text-amber-300'
                                      : 'text-brand-text-muted/60 hover:text-amber-300'
                                  }`}
                                  data-tooltip={isMultiSelected ? "Deselect" : "Select hotspot for batch action"}
                                >
                                  {isMultiSelected ? (
                                    <CheckSquare className="h-4 w-4 text-amber-400" />
                                  ) : (
                                    <Square className="h-4 w-4" />
                                  )}
                                </button>
                                <div className={`p-1.5 rounded shrink-0 transition-colors ${
                                  isMultiSelected
                                    ? 'bg-amber-500 text-black font-bold'
                                    : isHovered 
                                      ? 'bg-brand-accent text-white' 
                                      : isSelectedLeaf
                                        ? 'bg-brand-accent/25 text-brand-accent'
                                        : 'bg-[#252320] text-brand-text-muted group-hover:text-brand-accent'
                                }`}>
                                  {hs.is_leaf ? <Archive className="h-3.5 w-3.5" /> : <Layers className="h-3.5 w-3.5" />}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div 
                                    className={`text-sm font-bold truncate transition-colors ${
                                      isMultiSelected
                                        ? 'text-amber-300 font-semibold'
                                        : isHovered 
                                          ? 'text-white' 
                                          : isSelectedLeaf 
                                            ? 'text-white' 
                                            : 'text-white/90 group-hover:text-brand-accent'
                                    }`}
                                    title={hs.label}
                                  >
                                    {hs.label}
                                  </div>
                                  <div className="text-[10px] text-brand-text-muted tracking-wider uppercase font-mono mt-0.5 flex items-center gap-1.5 min-w-0">
                                    <span className="truncate whitespace-nowrap">
                                      {hs.is_leaf ? "Storage Location" : "Opens Sub-View"}
                                    </span>
                                    {isSelectedLeaf && (
                                      <span className="text-[9px] text-brand-accent font-semibold px-1.5 py-0.5 rounded bg-brand-accent/15 border border-brand-accent/30 lowercase shrink-0 leading-none">
                                        open
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${
                                isHovered ? 'text-brand-accent translate-x-0.5' : 'text-brand-text-muted group-hover:text-white'
                              }`} />
                            </div>

                            {isEditing && isOnline && (
                              <div className="mt-2.5 pt-2 border-t border-[#262320] flex items-center justify-end gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartMoveHotspot(hs);
                                  }}
                                  className="p-1 rounded text-brand-text-muted hover:text-purple-400 hover:bg-purple-500/10 transition-colors"
                                  data-tooltip={`Move "${hs.label}" to another view`}
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartReshape(hs);
                                  }}
                                  className="p-1 rounded text-brand-text-muted hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                                  data-tooltip={`Redraw boundary for "${hs.label}"`}
                                >
                                  <Crop className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingHotspot(hs);
                                  }}
                                  className="p-1 rounded text-brand-text-muted hover:text-brand-accent hover:bg-brand-accent/10 transition-colors"
                                  data-tooltip={`Edit "${hs.label}"`}
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteHotspot(hs);
                                  }}
                                  className="p-1 rounded text-brand-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                  data-tooltip={`Delete "${hs.label}"`}
                                  data-tooltip-variant="danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {filteredSortedHotspots.length > 8 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#262320] text-xs text-brand-text-muted">
                        <span>
                          Showing {displayedHotspots.length} of {filteredSortedHotspots.length} hotspots
                          {filteredSortedHotspots.length > 16 && isExtendedHotspotsView && " (capped at 16, scrollable)"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsExtendedHotspotsView(prev => !prev)}
                          className="text-xs text-brand-accent hover:underline flex items-center gap-1 font-semibold transition-colors"
                        >
                          {isExtendedHotspotsView ? (
                            <>
                              <ChevronUp className="h-3.5 w-3.5" />
                              <span>Collapse to 8 hotspots</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              <span>Extend to 16 hotspots (scrollable)</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Side Drawer for Leaf Hotspot */}
        {selectedLeafHotspot && (
          <div className="fixed inset-x-0 bottom-16 top-16 lg:static lg:sticky lg:top-4 lg:w-80 lg:self-start lg:max-h-[calc(100vh-6rem)] shrink-0 bg-[#1a1816] border-t lg:border border-[#332f2a] lg:rounded-lg flex flex-col overflow-hidden z-40 lg:z-auto shadow-2xl">
            <div className="flex items-center justify-between p-4 border-b border-[#332f2a] shrink-0">
              <h2 className="font-serif text-lg font-bold text-white tracking-widest uppercase truncate mr-2">{selectedLeafHotspot.label}</h2>
              <div className="flex items-center gap-1 shrink-0">
                {isOnline && (
                  <>
                    <button 
                      onClick={() => handleStartMoveHotspot(selectedLeafHotspot)}
                      className="p-1.5 text-brand-text-muted hover:text-purple-400 hover:bg-purple-500/10 rounded transition-colors"
                      data-tooltip={`Move "${selectedLeafHotspot.label}" to another view`}
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                    </button>
                    <button 
                      onClick={() => handleStartReshape(selectedLeafHotspot)}
                      className="p-1.5 text-brand-text-muted hover:text-sky-400 hover:bg-sky-500/10 rounded transition-colors"
                      data-tooltip={`Redraw boundary for "${selectedLeafHotspot.label}"`}
                    >
                      <Crop className="h-4 w-4" />
                    </button>
                    <button 
                      onClick={() => setEditingHotspot(selectedLeafHotspot)}
                      className="p-1.5 text-brand-text-muted hover:text-brand-accent hover:bg-brand-accent/10 rounded transition-colors"
                      data-tooltip={`Edit hotspot "${selectedLeafHotspot.label}"`}
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button 
                      onClick={() => handleDeleteHotspot(selectedLeafHotspot)}
                      className="p-1.5 text-brand-text-muted hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                      data-tooltip={`Delete hotspot "${selectedLeafHotspot.label}"`}
                      data-tooltip-variant="danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/deepini-note', JSON.stringify({
                          hotspotId: selectedLeafHotspot.id
                        }));
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => {
                        setNewNoteTarget({
                          x: 0.5,
                          y: 0.5,
                          hotspotId: selectedLeafHotspot.id
                        });
                        setEditingNote(null);
                        setIsNoteModalOpen(true);
                      }}
                      className="p-1.5 text-amber-400 hover:text-amber-300 hover:bg-amber-500/15 rounded cursor-grab active:cursor-grabbing transition-colors"
                      data-tooltip={`Write note about "${selectedLeafHotspot.label}" (Drag onto map or click)`}
                    >
                      <StickyNote className="h-4 w-4" />
                    </div>
                    <button
                      type="button"
                      onClick={() => setLendTargetHotspot(selectedLeafHotspot)}
                      className="p-1.5 text-amber-300 hover:text-amber-200 hover:bg-amber-500/15 rounded transition-colors"
                      data-tooltip={`Lend this location and all its contents`}
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button onClick={() => { setSelectedLeafHotspot(null); setHighlightedHotspotId(null); setLeafProjects([]); }} className="p-1.5 text-brand-text-muted hover:text-white transition-colors">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            
            <div className="p-4 flex-1 overflow-y-auto">
              {/* Active Loans Banner */}
              {activeLeafLoans.length > 0 && (() => {
                const totalUnits = activeLeafLoans.reduce((sum, l) => sum + (l.quantity || 1), 0);
                const uniqueBorrowers = Array.from(new Set(activeLeafLoans.map(l => l.borrower_name).filter(Boolean)));
                const singleBorrower = uniqueBorrowers.length === 1 ? uniqueBorrowers[0] : null;

                return (
                  <div className="mb-4 p-3 bg-amber-950/40 border border-amber-600/50 rounded-lg text-amber-200 text-xs shadow-sm">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[11px] text-amber-300">
                        <Share2 className="h-3.5 w-3.5 text-amber-400" />
                        <span>Items Currently Lent Out ({activeLeafLoans.length})</span>
                        <span className="text-[10px] font-mono text-brand-gold font-normal">
                          • {totalUnits} {totalUnits === 1 ? 'unit' : 'units'}
                        </span>
                      </div>
                      {isOnline && (
                        <button
                          type="button"
                          disabled={isReturningHotspotLoan}
                          onClick={async () => {
                            if (!confirm(`Return all ${activeLeafLoans.length} lent component(s) back to this location?`)) return;
                            setIsReturningHotspotLoan(true);
                            try {
                              for (const l of activeLeafLoans) {
                                if (l.source_location_id) await returnLentComponent(l.id, l.source_location_id);
                              }
                              const comps = await getHotspotComponents(selectedLeafHotspot.id);
                              setLeafComponents(comps);
                              const remaining = await getActiveLoansForHotspotTree(selectedLeafHotspot.id);
                              setActiveLeafLoans(remaining);
                            } catch (err: any) {
                              console.error(err);
                              alert("Failed to return components: " + err.message);
                            } finally {
                              setIsReturningHotspotLoan(false);
                            }
                          }}
                          className="px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded text-[10px] font-bold uppercase tracking-wider transition-colors disabled:opacity-50 flex items-center gap-1"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          <span>{isReturningHotspotLoan ? "Returning..." : "Return All"}</span>
                        </button>
                      )}
                    </div>

                    {singleBorrower && (
                      <div className="text-[11px] text-zinc-300 mb-2">
                        Lent to <strong className="text-white">{singleBorrower}</strong>
                        {activeLeafLoans[0].due_date && (
                          <span> • Due: {new Date(activeLeafLoans[0].due_date).toLocaleDateString()}</span>
                        )}.
                      </div>
                    )}

                    {/* Detailed list of components lent out */}
                    <div className="pt-2 border-t border-amber-600/30 space-y-1.5 max-h-60 overflow-y-auto pr-0.5 themed-scrollbar">
                      {activeLeafLoans.map((loan) => {
                        const compName = loan.component_name || loan.component?.name || (loan.loan_type === 'project' ? loan.project_name : "Component");
                        const meta = parseHotspotLoanMeta(loan.notes);
                        const cleanNote = meta ? meta.cleanNotes : loan.notes;
                        const days = loan.due_date ? calculateLoanDaysRemaining(loan.due_date) : null;
                        const isOverdue = days !== null && days < 0;

                        return (
                          <div
                            key={loan.id}
                            className="p-2 bg-black/40 border border-amber-500/25 rounded flex items-center justify-between gap-2 text-xs hover:border-amber-500/40 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <div className="p-1 rounded bg-amber-500/15 text-amber-400 shrink-0">
                                {loan.loan_type === 'project' ? <Compass className="h-3 w-3" /> : <Package className="h-3 w-3" />}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-bold text-amber-300 text-[11px] shrink-0">
                                    {loan.quantity}x
                                  </span>
                                  {loan.component_id ? (
                                    <button
                                      type="button"
                                      onClick={() => setQuickViewComponentId(loan.component_id)}
                                      className="font-semibold text-white hover:text-amber-300 text-left truncate transition-colors cursor-pointer"
                                      title="Quick view component"
                                    >
                                      {compName}
                                    </button>
                                  ) : (
                                    <span className="font-semibold text-white truncate">{compName}</span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5 flex-wrap">
                                  {!singleBorrower && (
                                    <span>To: <strong className="text-zinc-200">{loan.borrower_name}</strong></span>
                                  )}
                                  {loan.due_date && (
                                    <span className={isOverdue ? "text-red-400 font-semibold" : ""}>
                                      Due {new Date(loan.due_date).toLocaleDateString()}
                                      {isOverdue && ` (${Math.abs(days!)}d overdue)`}
                                    </span>
                                  )}
                                </div>

                                {cleanNote && (
                                  <div className="text-[10px] text-amber-200/70 italic truncate mt-0.5">
                                    {cleanNote}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {loan.component_id && (
                                <Link
                                  href={`/inventory/${loan.component_id}`}
                                  className="p-1 text-zinc-400 hover:text-white rounded hover:bg-white/5 transition-colors"
                                  title="Open component in full page"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </Link>
                              )}
                              {isOnline && (
                                <button
                                  type="button"
                                  disabled={isReturningHotspotLoan}
                                  onClick={() => handleReturnSingleLeafLoan(loan)}
                                  className="p-1 text-amber-300 hover:text-white hover:bg-amber-500/20 rounded transition-colors disabled:opacity-50"
                                  title="Return this item back to this location"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
              <div className="flex items-center justify-between mb-3">
                <div className="text-[10px] tracking-widest text-brand-text-muted uppercase font-medium">Contents</div>
                <button
                  type="button"
                  onClick={() => setIsAddingComponent(prev => !prev)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider transition-all border ${
                    isAddingComponent
                      ? 'bg-brand-accent border-brand-accent text-white'
                      : 'bg-brand-accent/15 border-brand-accent/40 text-brand-accent hover:bg-brand-accent hover:text-white'
                  }`}
                  data-tooltip="Add component to this location"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {/* Archived Projects Section */}
              {leafProjects.length > 0 && (
                <div className="mb-4">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand-gold mb-2">
                    <FolderArchive className="h-3.5 w-3.5" />
                    <span>Archived Projects ({leafProjects.length})</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {leafProjects.map(proj => (
                      <Link
                        key={proj.id}
                        href={`/projects/${proj.id}`}
                        className="flex items-center justify-between bg-black/40 border border-brand-gold/30 hover:border-brand-gold/70 p-3 rounded group transition-all"
                        data-tooltip="Click to view archived project details"
                      >
                        <div className="flex flex-col min-w-0 flex-1 mr-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-white group-hover:text-brand-gold transition-colors truncate">
                              {proj.name}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 bg-brand-gold/15 border border-brand-gold/40 text-brand-gold rounded uppercase font-bold tracking-wider shrink-0">
                              Archived
                            </span>
                          </div>
                          {proj.description && (
                            <p className="text-xs text-brand-text-muted truncate mt-0.5 group-hover:text-brand-text transition-colors">
                              {proj.description}
                            </p>
                          )}
                          <div className="flex items-center gap-3 mt-1.5 text-[10px] text-brand-text-muted">
                            <span>{proj.active_count ?? 0} active components</span>
                          </div>
                        </div>
                        <ExternalLink className="h-4 w-4 text-brand-text-muted group-hover:text-brand-gold transition-colors shrink-0" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Components Section Header if projects also exist */}
              {leafProjects.length > 0 && (
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-brand-text-muted mb-2 pt-2 border-t border-[#332f2a]">
                  <span>Components ({leafComponents.length})</span>
                </div>
              )}

              {leafComponents.length === 0 && leafProjects.length === 0 ? (
                <div className="text-sm text-brand-text-muted text-center py-6 border border-dashed border-[#332f2a] rounded flex flex-col items-center gap-2">
                  <span>This location is empty.</span>
                  {!isAddingComponent && (
                    <div className="flex items-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setIsAddingComponent(true)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-[#2a2a2a] hover:bg-brand-accent text-white rounded text-xs font-medium transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Components</span>
                      </button>
                      <Link
                        href={`/inventory/new?locationId=${selectedLeafHotspot.id}&roomId=${roomId}&returnTo=${encodeURIComponent(`/rooms/${roomId}?locateHotspot=${selectedLeafHotspot.id}`)}`}
                        className="flex items-center gap-1 px-3 py-1.5 bg-brand-accent/15 hover:bg-brand-accent border border-brand-accent/40 hover:border-brand-accent text-brand-accent hover:text-white rounded text-xs font-medium transition-colors"
                        data-tooltip="Create and assign new component to this location"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add New Component</span>
                      </Link>
                    </div>
                  )}
                </div>
              ) : leafComponents.length === 0 ? (
                <div className="text-xs text-brand-text-muted text-center py-4 border border-dashed border-[#332f2a] rounded mb-3">
                  No individual components stored in this compartment.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {leafComponents.map(lc => (
                    <div key={lc.component_id} className="flex items-center justify-between bg-black/40 border border-[#332f2a] p-2.5 rounded group hover:border-[#4a443c] transition-colors">
                      <div className="flex items-center gap-2.5 flex-1 min-w-0 mr-2">
                        {lc.components?.photo_url && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewImage({
                                url: lc.components!.photo_url!,
                                title: lc.components?.name || "Item",
                                subtitle: isPersonalItem(lc.components) ? "Personal Item Photo" : "Component Image"
                              });
                            }}
                            className="h-10 w-10 rounded border border-[#332f2a] hover:border-brand-accent overflow-hidden shrink-0 cursor-zoom-in group/thumb block bg-black/40"
                            data-tooltip="Click to view full image"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={lc.components.photo_url} alt={lc.components?.name} className="h-full w-full object-cover group-hover/thumb:scale-110 transition-transform duration-200" />
                          </button>
                        )}
                        <div 
                          onClick={() => setQuickViewComponentId(lc.component_id)}
                          className="flex flex-col flex-1 min-w-0 cursor-pointer group/item"
                          data-tooltip="Click to view item details"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span 
                              className="text-sm text-white font-medium truncate block max-w-full flex-1 min-w-0 group-hover/item:text-brand-accent transition-colors"
                              data-tooltip={lc.components?.name || "Unknown Item"}
                              data-tooltip-only-overflow=""
                            >
                              {lc.components?.name || "Unknown Item"}
                            </span>
                            {isPersonalItem(lc.components) && (
                              <span className="text-[9px] px-1.5 py-0.5 bg-brand-gold/10 border border-brand-gold/40 text-brand-gold rounded uppercase tracking-wider font-semibold shrink-0">
                                Personal
                              </span>
                            )}
                            {(() => {
                              const compNoteCount = spatialNotes.filter(n => n.component_id === lc.component_id).length;
                              if (compNoteCount === 0) return null;
                              return (
                                <span className="text-[9px] px-1.5 py-0.2 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded flex items-center gap-1 font-mono font-bold shrink-0" data-tooltip={`${compNoteCount} spatial note(s) linked to this item`}>
                                  <StickyNote className="h-2.5 w-2.5" />
                                  <span>{compNoteCount}</span>
                                </span>
                              );
                            })()}
                          </div>
                          {lc.components?.notes && (
                            <span className="text-[10px] text-brand-text-muted truncate group-hover/item:text-brand-text transition-colors">
                              {lc.components.notes}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                        {/* Draggable Note Chip for this Component */}
                        <div
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('application/deepini-note', JSON.stringify({
                              componentId: lc.component_id,
                              hotspotId: selectedLeafHotspot.id
                            }));
                            e.dataTransfer.effectAllowed = 'copy';
                          }}
                          onClick={() => {
                            setNewNoteTarget({
                              x: 0.5,
                              y: 0.5,
                              hotspotId: selectedLeafHotspot.id,
                              componentId: lc.component_id
                            });
                            setEditingNote(null);
                            setIsNoteModalOpen(true);
                          }}
                          className="p-1.5 text-amber-400 hover:text-amber-300 hover:bg-amber-500/15 rounded cursor-grab active:cursor-grabbing transition-colors"
                          data-tooltip={`Note for "${lc.components?.name || 'Item'}": Drag onto map or click to add`}
                        >
                          <StickyNote className="h-3.5 w-3.5" />
                        </div>

                        {/* Quantity Stepper */}
                        <ThemedNumberInput
                          size="sm"
                          min={1}
                          value={lc.quantity}
                          onChange={(val) => {
                            const qty = parseInt(val, 10);
                            if (!isNaN(qty) && qty > 0) {
                              handleUpdateLeafComponents(leafComponents.map(c => c.component_id === lc.component_id ? { ...c, quantity: qty } : c));
                            }
                          }}
                          className="w-16 border-[#332f2a] bg-[#141311]"
                          inputClassName="text-center font-mono font-bold text-xs"
                        />
                        
                        <button 
                          type="button"
                          onClick={() => handleUpdateLeafComponents(leafComponents.filter(c => c.component_id !== lc.component_id))}
                          className="p-1 text-brand-text-muted hover:text-red-400 transition-colors opacity-70 group-hover:opacity-100"
                          data-tooltip="Remove from location"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add Components Panel */}
              {(isAddingComponent || isEditing) && (
                <div className="mt-4 border-t border-[#332f2a] pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[10px] tracking-widest text-brand-text-muted uppercase font-medium">Add Items to Location</div>
                    <Link 
                      href={`/inventory/new?locationId=${selectedLeafHotspot.id}&roomId=${roomId}&returnTo=${encodeURIComponent(`/rooms/${roomId}?locateHotspot=${selectedLeafHotspot.id}`)}`} 
                      className="text-[10px] text-brand-accent hover:underline flex items-center gap-1 font-semibold"
                      data-tooltip="Create new component in inventory"
                    >
                      <Plus className="h-3 w-3" /> Add New Component
                    </Link>
                  </div>
                  
                  <div className="relative mb-3">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-brand-text-muted" />
                    <input 
                      type="text" 
                      placeholder="Search inventory..."
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="w-full bg-black/40 border border-[#332f2a] text-white text-sm pl-9 pr-3 py-2 rounded focus:border-brand-accent focus:outline-none"
                      autoFocus
                    />
                  </div>
                  
                  <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto themed-scrollbar pr-1">
                    {(() => {
                      const matched = filterAndRankInventory(
                        allInventory.filter(c => !leafComponents.some(lc => lc.component_id === c.id)),
                        searchQuery
                      );
                      if (matched.length === 0) {
                        return (
                          <div className="text-center py-4 text-xs text-brand-text-muted border border-dashed border-[#332f2a] rounded">
                            {searchQuery ? `No items match "${searchQuery}"` : "All inventory items are already in this location"}
                          </div>
                        );
                      }
                      return matched.slice(0, 50).map(c => (
                        <button 
                          key={c.id}
                          type="button"
                          onClick={() => {
                            handleUpdateLeafComponents([...leafComponents, { component_id: c.id, quantity: 1, components: c }]);
                            setSearchQuery("");
                          }}
                          className="flex items-center justify-between p-2.5 text-left bg-black/20 hover:bg-[#2a2825] border border-transparent hover:border-[#332f2a] rounded transition-colors group"
                        >
                          <div className="flex flex-col min-w-0 pr-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span 
                                className="text-sm text-brand-text group-hover:text-white font-medium truncate block max-w-full flex-1 min-w-0"
                                data-tooltip={c.name}
                                data-tooltip-only-overflow=""
                              >
                                {c.name}
                              </span>
                              {isPersonalItem(c) && (
                                <span className="text-[8px] px-1 py-0.2 bg-brand-gold/10 border border-brand-gold/40 text-brand-gold rounded uppercase tracking-wider font-semibold shrink-0">
                                  Personal
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-brand-text-muted">
                              Total: {c.totals?.total_owned_qty ?? 0} | In storage: {c.totals?.in_storage_qty ?? 0}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span
                              role="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setQuickViewComponentId(c.id);
                              }}
                              className="p-1.5 text-brand-text-muted hover:text-white hover:bg-[#333] rounded transition-colors"
                              data-tooltip="Quick View Component"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </span>
                            <Plus className="h-4 w-4 text-brand-accent group-hover:scale-110 transition-transform" />
                          </div>
                        </button>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {editingHotspot && (
        <HotspotConfigModal
          title="Edit Hotspot"
          initialLabel={editingHotspot.label}
          initialType={editingHotspot.is_leaf ? "leaf" : "drill"}
          submitText="Save Changes"
          onClose={() => setEditingHotspot(null)}
          onSubmit={(label, isLeaf) => {
            handleUpdateHotspotDetails(editingHotspot.id, label, isLeaf);
          }}
          onRedrawShape={() => handleStartReshape(editingHotspot)}
          onMoveHotspot={() => handleStartMoveHotspot(editingHotspot)}
          onLendHotspot={() => {
            setLendTargetHotspot(editingHotspot);
            setEditingHotspot(null);
          }}
          onInsertIntermediate={
            !editingHotspot.is_leaf && editingHotspot.child_photo_id
              ? () => handleOpenInsertIntermediate(editingHotspot)
              : undefined
          }
        />
      )}

      {insertIntermediateTarget && (
        <InsertIntermediateModal
          parentHotspot={insertIntermediateTarget.parentHotspot}
          childPhoto={insertIntermediateTarget.childPhoto}
          isSubmitting={isInsertingIntermediate}
          onClose={() => setInsertIntermediateTarget(null)}
          onSubmit={handleExecuteInsertIntermediate}
        />
      )}

      {targetMoveHotspot && (
        <MoveHotspotModal
          hotspot={targetMoveHotspot}
          currentPhotoId={activePhotoId || targetMoveHotspot.photo_id}
          photos={photos}
          allHotspots={hotspots}
          onClose={() => setTargetMoveHotspot(null)}
          onSelectDestination={handleSelectMoveDestination}
        />
      )}

      {/* Component Quick View Modal */}
      <ComponentQuickViewModal
        componentId={quickViewComponentId}
        isOpen={!!quickViewComponentId}
        onClose={() => setQuickViewComponentId(null)}
        currentHotspotId={selectedLeafHotspot?.id}
        roomId={roomId}
      />

      {/* Full Image Preview Modal */}
      <ImagePreviewModal
        isOpen={!!previewImage}
        imageUrl={previewImage?.url || null}
        title={previewImage?.title}
        subtitle={previewImage?.subtitle}
        onClose={() => setPreviewImage(null)}
      />

      {/* Spatial Note Create/Edit Modal */}
      <SpatialNoteModal
        isOpen={isNoteModalOpen}
        onClose={() => {
          setIsNoteModalOpen(false);
          setEditingNote(null);
          setNewNoteTarget(null);
        }}
        initialNote={editingNote}
        defaultX={newNoteTarget?.x ?? 0.5}
        defaultY={newNoteTarget?.y ?? 0.5}
        defaultHotspotId={newNoteTarget?.hotspotId ?? editingNote?.hotspot_id ?? selectedLeafHotspot?.id ?? null}
        defaultComponentId={newNoteTarget?.componentId ?? editingNote?.component_id ?? null}
        photoId={activePhotoId}
        availableHotspots={hotspots}
        availableComponents={allInventory}
        onSave={handleSaveSpatialNote}
        onDelete={handleDeleteSpatialNote}
      />

      {/* Lend Hotspot Modal (Single or Multi) */}
      {(lendTargetHotspot || (lendTargetHotspotIds && lendTargetHotspotIds.length > 0)) && (
        <LendModal
          isOpen={!!lendTargetHotspot || !!(lendTargetHotspotIds && lendTargetHotspotIds.length > 0)}
          onClose={() => {
            setLendTargetHotspot(null);
            setLendTargetHotspotIds(null);
          }}
          onSuccess={async () => {
            const hid = lendTargetHotspot?.id;
            const hids = lendTargetHotspotIds;
            setLendTargetHotspot(null);
            setLendTargetHotspotIds(null);
            setSelectedHotspotIds(new Set());
            if (selectedLeafHotspot && (selectedLeafHotspot.id === hid || (hids && hids.includes(selectedLeafHotspot.id)))) {
              const comps = await getHotspotComponents(selectedLeafHotspot.id);
              setLeafComponents(comps);
              const loans = await getActiveLoansForHotspotTree(selectedLeafHotspot.id);
              setActiveLeafLoans(loans);
            }
          }}
          initialType="hotspot"
          initialHotspotId={lendTargetHotspot?.id}
          initialHotspotIds={lendTargetHotspotIds || (lendTargetHotspot ? [lendTargetHotspot.id] : undefined)}
        />
      )}
    </div>
  );
}
