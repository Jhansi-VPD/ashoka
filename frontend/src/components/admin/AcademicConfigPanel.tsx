'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building,
  CheckCircle2,
  DoorOpen,
  GitBranch,
  Layers,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Badge,
  Card,
  EmptyState,
  Modal,
  PaginationBar,
  SectionHeader,
  StatCard,
  TableWrap,
  Select,
} from '@/components/ui/SharedUI';
import {
  addElectiveOptionApi,
  addRegulationApi,
  assignProjectSupervisorAdminApi,
  confirmElectiveSelectionsApi,
  createAcademicYearApi,
  createBatchApi,
  createBranchApi,
  createCourseApi,
  createCurriculumStructureApi,
  createDepartmentApi,
  createElectiveGroupApi,
  createExamCentreApi,
  createExamRoomApi,
  createSemesterApi,
  createSubjectApi,
  deleteAcademicYearApi,
  deleteBatchApi,
  deleteBranchApi,
  deleteCourseApi,
  deleteCurriculumStructureApi,
  deleteDepartmentApi,
  deleteElectiveGroupApi,
  deleteElectiveOptionApi,
  deleteExamCentreApi,
  deleteExamRoomApi,
  deleteRegulationApi,
  deleteSemesterApi,
  deleteSubjectApi,
  listExamCentresApi,
  listRegulationsApi,
  unmapCurriculumSubjectApi,
  updateAcademicYearApi,
  updateBatchApi,
  updateBranchApi,
  updateCourseApi,
  updateCurriculumSemesterApi,
  updateCurriculumStructureApi,
  updateDepartmentApi,
  updateElectiveGroupApi,
  updateElectiveOptionApi,
  updateExamCentreApi,
  updateExamRoomApi,
  updateSemesterApi,
  updateSubjectApi,
  verifyInternshipAdminApi,
} from '@/lib/apiClient';
import {
  type AcademicEntityFieldErrors,
  type DepartmentFieldErrors,
  type DepartmentFormField,
  formatDerivedAcademicYear,
  validateAcademicYearFields,
  validateBranchFormFields,
  validateCourseFormFields,
  validateCurriculumSemesterRuleFields,
  validateCurriculumStructureFields,
  validateDepartmentFormFields,
  validateSectionBatchFields,
  validateSemesterFields,
  validateSubjectFormFields,
} from '@/lib/cmsUtils';
import {
  AcademicYear,
  Branch,
  CmsState,
  Course,
  CurriculumSemester,
  CurriculumStructure,
  Department,
  ElectiveGroup,
  ElectiveOption,
  ExamRoom,
  Subject,
} from '@/types/cms';

export type AcademicSubTab = 'departments' | 'programs' | 'curriculum' | 'rooms';

interface ExamCentreRow {
  id: string;
  code: string;
  name: string;
  address: string;
  rooms?: Array<{ id: string }>;
}

interface AcademicConfigPanelProps {
  state: CmsState;
  subTab: AcademicSubTab;
  onSubTabChange: (next: AcademicSubTab) => void;
  reloadAdminData: () => Promise<void>;
  setToast: (msg: string | null) => void;
  pendingElectiveReqsCount: number;
  onOpenRequestQueue: () => void;
  onViewDepartmentFaculty: (deptId: string) => void;
  onViewDepartmentStudents: (deptId: string, branchId?: string) => void;
}

const SUB_TABS: Array<{ id: AcademicSubTab; label: string }> = [
  { id: 'departments', label: 'Departments' },
  { id: 'programs', label: 'Courses, Branches & Sections' },
  { id: 'curriculum', label: 'Subjects, Curriculum & Sem 5–8' },
  { id: 'rooms', label: 'Exam Rooms & Centres' },
];

/**
 * Full Academic Configuration module covering Departments, Courses, Branches,
 * Academic Years, Semesters (with derived Study Years), Sections/Batches,
 * Subjects, Curriculum & Sem 5-8 rules, and Exam Rooms & Centres.
 */
export function AcademicConfigPanel({
  state,
  subTab,
  onSubTabChange,
  reloadAdminData,
  setToast,
  pendingElectiveReqsCount,
  onOpenRequestQueue,
  onViewDepartmentFaculty,
  onViewDepartmentStudents,
}: AcademicConfigPanelProps) {
  // ---- Regulations & Exam Centres secondary state ----
  const [regulations, setRegulations] = useState<Array<{ code: string; label: string; source: string }>>([]);
  const [newRegulationCode, setNewRegulationCode] = useState('');
  const [examCentres, setExamCentres] = useState<ExamCentreRow[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([listRegulationsApi(), listExamCentresApi()]).then(([regRes, cenRes]) => {
      if (!active) return;
      if (regRes.status === 'fulfilled') {
        setRegulations(regRes.value);
      } else {
        setToast(regRes.reason instanceof Error ? regRes.reason.message : 'Unable to load regulations.');
      }
      if (cenRes.status === 'fulfilled') {
        setExamCentres(cenRes.value);
      } else {
        setToast(cenRes.reason instanceof Error ? cenRes.reason.message : 'Unable to load examination centres.');
      }
    });
    return () => {
      active = false;
    };
  }, [setToast, state.curriculumStructures?.length, state.examRooms.length]);

  const refreshAuxiliaryLists = async () => {
    const [regRes, cenRes] = await Promise.allSettled([listRegulationsApi(), listExamCentresApi()]);
    if (regRes.status === 'fulfilled') {
      setRegulations(regRes.value);
    } else {
      setToast(regRes.reason instanceof Error ? regRes.reason.message : 'Unable to refresh regulations.');
    }
    if (cenRes.status === 'fulfilled') {
      setExamCentres(cenRes.value);
    } else {
      setToast(cenRes.reason instanceof Error ? cenRes.reason.message : 'Unable to refresh examination centres.');
    }
  };

  // ---- Sub-tab 1: Departments ----
  const [addDeptOpen, setAddDeptOpen] = useState(false);
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [deptFormErrors, setDeptFormErrors] = useState<DepartmentFieldErrors>({});
  const [deptSubmitting, setDeptSubmitting] = useState(false);
  const [deptSearch, setDeptSearch] = useState('');
  const [deptStatusFilter, setDeptStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');
  const [deptPage, setDeptPage] = useState(1);
  const [deptPageSize, setDeptPageSize] = useState(10);

  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [editDeptCode, setEditDeptCode] = useState('');
  const [editDeptName, setEditDeptName] = useState('');
  const [editDeptStatus, setEditDeptStatus] = useState<'Active' | 'Inactive'>('Active');
  const [editDeptHodId, setEditDeptHodId] = useState('');
  const [editDeptErrors, setEditDeptErrors] = useState<DepartmentFieldErrors>({});
  const [editDeptStatusConfirm, setEditDeptStatusConfirm] = useState(false);
  const [editDeptSubmitting, setEditDeptSubmitting] = useState(false);

  const clearDeptError = (
    setter: React.Dispatch<React.SetStateAction<DepartmentFieldErrors>>,
    field: DepartmentFormField
  ) => {
    setter((p) => (p[field] || p.form ? { ...p, [field]: undefined, form: undefined } : p));
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateDepartmentFormFields(
      { code: newDeptCode, name: newDeptName },
      { existingDepartments: state.departments }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      setDeptFormErrors({ ...check.errors, form: 'Fix highlighted errors before creating the department.' });
      return;
    }
    setDeptFormErrors({});
    setDeptSubmitting(true);
    try {
      await createDepartmentApi({ code: check.normalizedCode, name: check.normalizedName });
      setNewDeptCode('');
      setNewDeptName('');
      setAddDeptOpen(false);
      await reloadAdminData();
      setToast(`Department "${check.normalizedCode} — ${check.normalizedName}" created.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create department.';
      const low = msg.toLowerCase();
      setDeptFormErrors({ form: msg, ...(low.includes('code') ? { code: msg } : {}), ...(low.includes('name') ? { name: msg } : {}) });
      setToast(msg);
    } finally {
      setDeptSubmitting(false);
    }
  };

  const openEditDepartmentModal = (d: Department) => {
    const currentHod = state.faculty.find((f) => f.departmentId === d.id && f.isDepartmentHead && f.status === 'Active');
    setEditingDept(d);
    setEditDeptCode(d.code);
    setEditDeptName(d.name);
    setEditDeptStatus(d.status);
    setEditDeptHodId(currentHod?.id ?? '');
    setEditDeptErrors({});
    setEditDeptStatusConfirm(false);
  };

  const handleUpdateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDept) return;
    const check = validateDepartmentFormFields(
      { code: editDeptCode, name: editDeptName },
      { existingDepartments: state.departments, editingId: editingDept.id }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      setEditDeptErrors({ ...check.errors, form: 'Fix highlighted errors before saving.' });
      return;
    }
    if (editDeptStatus === 'Inactive' && editingDept.status === 'Active' && !editDeptStatusConfirm) {
      setEditDeptStatusConfirm(true);
      return;
    }
    setEditDeptErrors({});
    setEditDeptSubmitting(true);
    try {
      await updateDepartmentApi(editingDept.id, {
        code: check.normalizedCode,
        name: check.normalizedName,
        status: editDeptStatus,
        hodFacultyId: editDeptHodId || null,
      });
      setEditingDept(null);
      setEditDeptStatusConfirm(false);
      await reloadAdminData();
      setToast(`Updated department "${check.normalizedCode} — ${check.normalizedName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update department.';
      const low = msg.toLowerCase();
      setEditDeptErrors({ form: msg, ...(low.includes('code') ? { code: msg } : {}), ...(low.includes('name') ? { name: msg } : {}) });
      setToast(msg);
    } finally {
      setEditDeptSubmitting(false);
    }
  };

  // ---- Sub-tab 2: Academic Years, Semesters, Courses, Branches & Sections ----
  const activeDepts = state.departments.filter((d) => d.status === 'Active');
  const currentAyId = state.academicYears.find((y) => y.isCurrent)?.id ?? state.academicYears[0]?.id ?? '';

  // Academic Year Modal
  const [ayModalOpen, setAyModalOpen] = useState(false);
  const [editingAyId, setEditingAyId] = useState<string | null>(null);
  const [ayLabel, setAyLabel] = useState('');
  const [ayCurrent, setAyCurrent] = useState(false);
  const [ayStartDate, setAyStartDate] = useState('');
  const [ayEndDate, setAyEndDate] = useState('');
  const [ayDepartmentIds, setAyDepartmentIds] = useState<string[]>([]);
  const [ayCourseIds, setAyCourseIds] = useState<string[]>([]);
  const [ayRegulations, setAyRegulations] = useState<string[]>([]);
  const [aySemesters, setAySemesters] = useState<number[]>([1, 2, 3, 4, 5, 6, 7, 8]);
  const [ayMid1Days, setAyMid1Days] = useState('');
  const [ayMid2Days, setAyMid2Days] = useState('');
  const [ayPracticalDays, setAyPracticalDays] = useState('');
  const [aySemExamDays, setAySemExamDays] = useState('');
  const [ayTemplateName, setAyTemplateName] = useState('Two-Mid + Semester Examination');
  const [ayErrors, setAyErrors] = useState<AcademicEntityFieldErrors>({});
  const [aySubmitting, setAySubmitting] = useState(false);

  // Semester Modal
  const [semModalOpen, setSemModalOpen] = useState(false);
  const [editingSemester, setEditingSemester] = useState<{ id: string; number: number; label: string } | null>(null);
  const [semNum, setSemNum] = useState(9);
  const [semLabel, setSemLabel] = useState('');
  const [semErrors, setSemErrors] = useState<AcademicEntityFieldErrors>({});
  const [semSubmitting, setSemSubmitting] = useState(false);

  // Course Add/Edit Modal + Pagination
  const [courseSearch, setCourseSearch] = useState('');
  const [courseDeptFilter, setCourseDeptFilter] = useState('');
  const [coursePage, setCoursePage] = useState(1);
  const [coursePageSize, setCoursePageSize] = useState(10);
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [courseCode, setCourseCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [courseDeptId, setCourseDeptId] = useState('');
  const [courseErrors, setCourseErrors] = useState<AcademicEntityFieldErrors>({});
  const [courseSubmitting, setCourseSubmitting] = useState(false);

  // Branch Add/Edit Modal + Pagination
  const [branchSearch, setBranchSearch] = useState('');
  const [branchDeptFilter, setBranchDeptFilter] = useState('');
  const [branchPage, setBranchPage] = useState(1);
  const [branchPageSize, setBranchPageSize] = useState(10);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCourseId, setBranchCourseId] = useState('');
  const [branchDeptId, setBranchDeptId] = useState('');
  const [branchErrors, setBranchErrors] = useState<AcademicEntityFieldErrors>({});
  const [branchSubmitting, setBranchSubmitting] = useState(false);

  // Sections / Batches Cascading Filters, Add/Edit Modals & Pagination
  const [secDeptFilter, setSecDeptFilter] = useState('');
  const [secCourseFilter, setSecCourseFilter] = useState('');
  const [secBranchFilter, setSecBranchFilter] = useState('');
  const [secAyFilter, setSecAyFilter] = useState('');
  const [secSemFilter, setSecSemFilter] = useState('');
  const [secSearch, setSecSearch] = useState('');
  const [secPage, setSecPage] = useState(1);
  const [secPageSize, setSecPageSize] = useState(10);
  const [secModalOpen, setSecModalOpen] = useState(false);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [secNamesInput, setSecNamesInput] = useState('');
  const [secBranchId, setSecBranchId] = useState('');
  const [secSemId, setSecSemId] = useState('');
  const [secAyId, setSecAyId] = useState('');
  const [secErrors, setSecErrors] = useState<AcademicEntityFieldErrors>({});
  const [secSubmitting, setSecSubmitting] = useState(false);

  // ---- Sub-tab 3: Subjects, Curriculum, Electives & Sem 8 Projects ----
  const [currFocus, setCurrFocus] = useState<'all' | 'subjects' | 'structure' | 'electives' | 'capstone'>('all');
  const [subSearch, setSubSearch] = useState('');
  const [subCourseFilter, setSubCourseFilter] = useState('');
  const [subBranchFilter, setSubBranchFilter] = useState('');
  const [subSemFilter, setSubSemFilter] = useState('');
  const [subTypeFilter, setSubTypeFilter] = useState<'all' | 'core' | 'elective'>('all');
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subBranchId, setSubBranchId] = useState('');
  const [subSemId, setSubSemId] = useState('');
  const [subCredits, setSubCredits] = useState(3);
  const [subMaxMarks, setSubMaxMarks] = useState(100);
  const [subElective, setSubElective] = useState(false);
  const [subErrors, setSubErrors] = useState<AcademicEntityFieldErrors>({});
  const [subSubmitting, setSubSubmitting] = useState(false);

  // Curriculum Structure & Semester Rules Modals
  const [selectedCurrStructId, setSelectedCurrStructId] = useState('');
  const [currModalOpen, setCurrModalOpen] = useState(false);
  const [currName, setCurrName] = useState('');
  const [currAyId, setCurrAyId] = useState('');
  const [currCourseId, setCurrCourseId] = useState('');
  const [currBranchId, setCurrBranchId] = useState('');
  const [currReg, setCurrReg] = useState('');
  const [currErrors, setCurrErrors] = useState<AcademicEntityFieldErrors>({});
  const [currSubmitting, setCurrSubmitting] = useState(false);
  const [editingStruct, setEditingStruct] = useState<CurriculumStructure | null>(null);
  const [editStructName, setEditStructName] = useState('');
  const [editStructReg, setEditStructReg] = useState('');
  const [editStructError, setEditStructError] = useState<string | null>(null);
  const [editStructSubmitting, setEditStructSubmitting] = useState(false);

  const [editCurSem, setEditCurSem] = useState<CurriculumSemester | null>(null);
  const [csType, setCsType] = useState<'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR'>('REGULAR');
  const [csMin, setCsMin] = useState(1);
  const [csMax, setCsMax] = useState(2);
  const [csStart, setCsStart] = useState('');
  const [csEnd, setCsEnd] = useState('');
  const [csDeadline, setCsDeadline] = useState('');
  const [csNotes, setCsNotes] = useState('');
  const [csErrors, setCsErrors] = useState<AcademicEntityFieldErrors>({});
  const [csSubmitting, setCsSubmitting] = useState(false);

  // Elective Groups & Options Modals
  const [elecGroupModalOpen, setElecGroupModalOpen] = useState(false);
  const [elecOptModalOpen, setElecOptModalOpen] = useState(false);
  const [newGrpCurSemId, setNewGrpCurSemId] = useState('');
  const [newGrpName, setNewGrpName] = useState('');
  const [newGrpMin, setNewGrpMin] = useState(1);
  const [newGrpMax, setNewGrpMax] = useState(2);
  const [newGrpStart, setNewGrpStart] = useState('');
  const [newGrpEnd, setNewGrpEnd] = useState('');
  const [newGrpDeadline, setNewGrpDeadline] = useState('');
  const [editingElecGroup, setEditingElecGroup] = useState<ElectiveGroup | null>(null);
  const [editGrpName, setEditGrpName] = useState('');
  const [editGrpMin, setEditGrpMin] = useState(1);
  const [editGrpMax, setEditGrpMax] = useState(2);
  const [editGrpStart, setEditGrpStart] = useState('');
  const [editGrpEnd, setEditGrpEnd] = useState('');
  const [editGrpDeadline, setEditGrpDeadline] = useState('');
  const [newOptGroupId, setNewOptGroupId] = useState('');
  const [newOptSubId, setNewOptSubId] = useState('');
  const [newOptFacId, setNewOptFacId] = useState('');
  const [newOptCap, setNewOptCap] = useState(40);
  const [editingElecOption, setEditingElecOption] = useState<ElectiveOption | null>(null);
  const [editOptFacId, setEditOptFacId] = useState('');
  const [editOptCap, setEditOptCap] = useState(40);
  const [elecError, setElecError] = useState<string | null>(null);
  const [elecSubmitting, setElecSubmitting] = useState(false);

  // Sem 8 Capstone Filters & Pagination
  const [capSearch, setCapSearch] = useState('');
  const [capStatusFilter, setCapStatusFilter] = useState<'all' | 'Submitted' | 'In Progress' | 'Approved' | 'Evaluated'>('all');
  const [projPage, setProjPage] = useState(1);
  const [projPageSize, setProjPageSize] = useState(6);
  const [internPage, setInternPage] = useState(1);
  const [internPageSize, setInternPageSize] = useState(6);
  const [projSupMap, setProjSupMap] = useState<Record<string, string>>({});
  const [internSupMap, setInternSupMap] = useState<Record<string, string>>({});

  // Shared Guarded Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<{
    entityLabel: string;
    itemTitle: string;
    warning: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openDeleteConfirm = (cfg: {
    entityLabel: string;
    itemTitle: string;
    warning?: string;
    onConfirm: () => Promise<void>;
  }) => {
    setDeleteError(null);
    setDeleteTarget({
      entityLabel: cfg.entityLabel,
      itemTitle: cfg.itemTitle,
      warning: cfg.warning ?? 'This action permanently removes the unused record. Linked historical records remain protected.',
      onConfirm: cfg.onConfirm,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteSubmitting(true);
    try {
      await deleteTarget.onConfirm();
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete record.';
      setDeleteError(msg);
      setToast(msg);
    } finally {
      setDeleteSubmitting(false);
    }
  };

  // ---- Sub-tab 4: Exam Centres & Exam Rooms ----
  const [centreSearch, setCentreSearch] = useState('');
  const [centrePage, setCentrePage] = useState(1);
  const [centrePageSize, setCentrePageSize] = useState(10);
  const [centreModalOpen, setCentreModalOpen] = useState(false);
  const [editingCentre, setEditingCentre] = useState<ExamCentreRow | null>(null);
  const [centreCode, setCentreCode] = useState('');
  const [centreName, setCentreName] = useState('');
  const [centreAddr, setCentreAddr] = useState('');
  const [centreError, setCentreError] = useState<string | null>(null);
  const [centreSubmitting, setCentreSubmitting] = useState(false);

  const [roomSearch, setRoomSearch] = useState('');
  const [roomCentreFilter, setRoomCentreFilter] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState<'all' | 'Available' | 'Maintenance'>('all');
  const [roomPage, setRoomPage] = useState(1);
  const [roomPageSize, setRoomPageSize] = useState(10);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<ExamRoom | null>(null);
  const [roomCentreId, setRoomCentreId] = useState('');
  const [roomNum, setRoomNum] = useState('');
  const [roomBldg, setRoomBldg] = useState('');
  const [roomFloor, setRoomFloor] = useState('Floor 1');
  const [roomRows, setRoomRows] = useState(5);
  const [roomCols, setRoomCols] = useState(6);
  const [roomCap, setRoomCap] = useState(30);
  const [roomAccessible, setRoomAccessible] = useState(true);
  const [roomStatus, setRoomStatus] = useState<'Available' | 'Maintenance'>('Available');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomSubmitting, setRoomSubmitting] = useState(false);

  // ---- Modal Open Helpers ----
  const openCentreModal = (existing?: ExamCentreRow) => {
    setEditingCentre(existing ?? null);
    setCentreCode(existing?.code ?? '');
    setCentreName(existing?.name ?? '');
    setCentreAddr(existing?.address ?? '');
    setCentreError(null);
    setCentreModalOpen(true);
  };

  const openRoomModal = (existing?: ExamRoom) => {
    setEditingRoom(existing ?? null);
    setRoomCentreId(existing?.centreId ?? examCentres[0]?.id ?? '');
    setRoomNum(existing?.roomNumber ?? '');
    setRoomBldg(existing?.building ?? 'Academic Block A');
    setRoomFloor(existing?.floor ?? 'Floor 1');
    const rows = existing?.rowsCount ?? 5;
    const cols = existing?.columnsCount ?? 6;
    setRoomRows(rows);
    setRoomCols(cols);
    setRoomCap(existing?.capacity ?? rows * cols);
    setRoomAccessible(existing?.accessible ?? true);
    setRoomStatus(existing?.status ?? 'Available');
    setRoomError(null);
    setRoomModalOpen(true);
  };

  const handleSaveCentre = async (e: React.FormEvent) => {
    e.preventDefault();
    setCentreError(null);
    const code = centreCode.trim().toUpperCase();
    const name = centreName.trim();
    const addr = centreAddr.trim();
    if (!/^[A-Z0-9_-]{2,16}$/.test(code)) {
      setCentreError('Centre code must be 2–16 letters, digits, hyphens, or underscores.');
      return;
    }
    if (name.length < 2) {
      setCentreError('Centre name must be at least 2 characters.');
      return;
    }
    if (addr.length < 3) {
      setCentreError('Centre address must be at least 3 characters.');
      return;
    }
    setCentreSubmitting(true);
    try {
      if (editingCentre) {
        await updateExamCentreApi(editingCentre.id, { code, name, address: addr });
        setToast(`Updated Exam Centre ${code}.`);
      } else {
        await createExamCentreApi({ code, name, address: addr });
        setToast(`Created Exam Centre ${code}.`);
      }
      setCentreModalOpen(false);
      await refreshAuxiliaryLists();
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save exam centre.';
      setCentreError(msg);
      setToast(msg);
    } finally {
      setCentreSubmitting(false);
    }
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError(null);
    const rmNo = roomNum.trim().toUpperCase();
    const bldg = roomBldg.trim();
    const floor = roomFloor.trim() || 'Floor 1';
    const rows = Number(roomRows);
    const cols = Number(roomCols);
    const maxSeats = rows * cols;
    const cap = Number(roomCap);
    if (!/^[A-Z0-9-]{2,20}$/.test(rmNo)) {
      setRoomError('Room number must be 2–20 letters, digits, or hyphens.');
      return;
    }
    if (bldg.length < 2) {
      setRoomError('Building name must be at least 2 characters.');
      return;
    }
    if (!Number.isInteger(rows) || rows < 1 || rows > 20 || !Number.isInteger(cols) || cols < 1 || cols > 20) {
      setRoomError('Grid rows and columns must each be whole numbers between 1 and 20.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || cap > maxSeats) {
      setRoomError(`Usable capacity must be between 1 and ${maxSeats} (${rows} × ${cols}).`);
      return;
    }
    setRoomSubmitting(true);
    try {
      const payload = {
        centreId: roomCentreId || null,
        roomNumber: rmNo,
        building: bldg,
        floor,
        rowsCount: rows,
        columnsCount: cols,
        capacity: cap,
        accessible: roomAccessible,
        status: roomStatus,
      };
      if (editingRoom) {
        await updateExamRoomApi(editingRoom.id, payload);
        setToast(`Updated room ${rmNo} (${rows}×${cols}, ${cap} seats).`);
      } else {
        await createExamRoomApi(payload);
        setToast(`Added room ${rmNo} (${rows}×${cols}, ${cap} seats).`);
      }
      setRoomModalOpen(false);
      await Promise.all([refreshAuxiliaryLists(), reloadAdminData()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save exam room.';
      setRoomError(msg);
      setToast(msg);
    } finally {
      setRoomSubmitting(false);
    }
  };
  const openCourseModal = (existing?: Course) => {
    setEditingCourse(existing ?? null);
    setCourseCode(existing?.code ?? '');
    setCourseName(existing?.name ?? '');
    setCourseDeptId(existing?.departmentId ?? activeDepts[0]?.id ?? '');
    setCourseErrors({});
    setCourseModalOpen(true);
  };

  const openBranchModal = (existing?: Branch) => {
    setEditingBranch(existing ?? null);
    setBranchCode(existing?.code ?? '');
    setBranchName(existing?.name ?? '');
    setBranchCourseId(existing?.courseId ?? state.courses[0]?.id ?? '');
    setBranchDeptId(existing?.departmentId ?? activeDepts[0]?.id ?? '');
    setBranchErrors({});
    setBranchModalOpen(true);
  };

  const openSectionModal = (existing?: { id: string; name: string; branchId: string; semesterId: string; academicYearId: string }) => {
    setEditingBatchId(existing?.id ?? null);
    setSecNamesInput(existing?.name ?? '');
    setSecBranchId(existing?.branchId ?? (secBranchFilter || state.branches[0]?.id || ''));
    setSecSemId(existing?.semesterId ?? (secSemFilter || state.semesters[0]?.id || ''));
    setSecAyId(existing?.academicYearId ?? (secAyFilter || currentAyId));
    setSecErrors({});
    setSecModalOpen(true);
  };

  const openSubjectModal = (existing?: Subject) => {
    setEditingSubject(existing ?? null);
    setSubCode(existing?.code ?? '');
    setSubName(existing?.name ?? '');
    setSubBranchId(existing?.branchId ?? (subBranchFilter || state.branches[0]?.id || ''));
    setSubSemId(existing?.semesterId ?? (subSemFilter || state.semesters[0]?.id || ''));
    setSubCredits(existing?.credits ?? 3);
    setSubMaxMarks(existing?.maxMarks ?? 100);
    setSubElective(Boolean(existing?.isElective));
    setSubErrors({});
    setSubModalOpen(true);
  };

  // ---- Save Handlers ----
  const openAcademicYearModal = (existing?: AcademicYear) => {
    setAyErrors({});
    if (existing) {
      const tpl = (existing.calendarTemplate ?? {}) as Record<string, unknown>;
      const mapped = Array.isArray((existing.semesterMapping as { semesters?: unknown[] } | null)?.semesters)
        ? (existing.semesterMapping as { semesters: number[] }).semesters
        : [1, 2, 3, 4, 5, 6, 7, 8];
      setEditingAyId(existing.id);
      setAyLabel(existing.label);
      setAyCurrent(existing.isCurrent);
      setAyStartDate(existing.startDate ?? '');
      setAyEndDate(existing.endDate ?? '');
      setAyDepartmentIds(existing.applicableDepartmentIds ?? []);
      setAyCourseIds(existing.applicableCourseIds ?? []);
      setAyRegulations(existing.applicableRegulations ?? []);
      setAySemesters(mapped);
      setAyTemplateName(typeof tpl.patternName === 'string' ? tpl.patternName : 'Two-Mid + Semester Examination');
      setAyMid1Days(typeof tpl.mid1DurationDays === 'number' ? String(tpl.mid1DurationDays) : '');
      setAyMid2Days(typeof tpl.mid2DurationDays === 'number' ? String(tpl.mid2DurationDays) : '');
      setAyPracticalDays(typeof tpl.practicalDurationDays === 'number' ? String(tpl.practicalDurationDays) : '');
      setAySemExamDays(typeof tpl.semExamDurationDays === 'number' ? String(tpl.semExamDurationDays) : '');
    } else {
      setEditingAyId(null);
      setAyLabel('');
      setAyCurrent(false);
      setAyStartDate('');
      setAyEndDate('');
      setAyDepartmentIds(activeDepts.map((d) => d.id));
      setAyCourseIds(state.courses.map((c) => c.id));
      setAyRegulations(regulations[0] ? [regulations[0].code] : []);
      setAySemesters([1, 2, 3, 4, 5, 6, 7, 8]);
      setAyTemplateName('Two-Mid + Semester Examination');
      setAyMid1Days('');
      setAyMid2Days('');
      setAyPracticalDays('');
      setAySemExamDays('');
    }
    setAyModalOpen(true);
  };

  const handleSaveAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    const otherYears = editingAyId
      ? state.academicYears.filter((y) => y.id !== editingAyId)
      : state.academicYears;
    const check = validateAcademicYearFields({ label: ayLabel }, { existingYears: otherYears });
    const nextErrors: AcademicEntityFieldErrors = { ...check.errors };

    if ((ayStartDate && !ayEndDate) || (!ayStartDate && ayEndDate)) {
      nextErrors.dates = 'Provide both Start Date and End Date for the Academic Year.';
    } else if (ayStartDate && ayEndDate && ayEndDate <= ayStartDate) {
      nextErrors.dates = `End Date (${ayEndDate}) must be strictly after Start Date (${ayStartDate}).`;
    }
    if (!ayStartDate || !ayEndDate) {
      nextErrors.dates = 'Academic Year Start Date and End Date are required.';
    }
    if (aySemesters.length === 0) {
      nextErrors.semesters = 'Select at least one applicable semester (1–8).';
    }
    const durCheck = (val: string) => {
      if (!val.trim()) return undefined;
      const n = Number(val);
      return Number.isInteger(n) && n >= 1 ? n : NaN;
    };
    const m1 = durCheck(ayMid1Days);
    const m2 = durCheck(ayMid2Days);
    const pr = durCheck(ayPracticalDays);
    const se = durCheck(aySemExamDays);
    if ([m1, m2, pr, se].some((v) => typeof v === 'number' && Number.isNaN(v))) {
      nextErrors.template = 'Configured examination durations must be positive integers (>= 1 day).';
    }

    if (!check.valid || !check.normalizedLabel || Object.keys(nextErrors).length > 0) {
      setAyErrors(nextErrors);
      return;
    }

    const oddSems = aySemesters.filter((n) => n % 2 === 1).sort((a, b) => a - b);
    const evenSems = aySemesters.filter((n) => n % 2 === 0).sort((a, b) => a - b);
    const payload = {
      label: check.normalizedLabel,
      isCurrent: ayCurrent,
      startDate: ayStartDate,
      endDate: ayEndDate,
      applicableDepartmentIds: ayDepartmentIds,
      applicableCourseIds: ayCourseIds,
      applicableRegulations: ayRegulations,
      semesterMapping: {
        pattern: 'TWO_MID_ONE_SEMESTER',
        semesters: [...aySemesters].sort((a, b) => a - b),
        oddSemesters: oddSems,
        evenSemesters: evenSems,
      },
      calendarTemplate: {
        patternName: ayTemplateName.trim() || 'Two-Mid + Semester Examination',
        examsPerSemester: ['MID_1', 'MID_2', 'SEMESTER_EXAM'],
        ...(typeof m1 === 'number' ? { mid1DurationDays: m1 } : {}),
        ...(typeof m2 === 'number' ? { mid2DurationDays: m2 } : {}),
        ...(typeof pr === 'number' ? { practicalDurationDays: pr } : {}),
        ...(typeof se === 'number' ? { semExamDurationDays: se } : {}),
      },
    };

    setAyErrors({});
    setAySubmitting(true);
    try {
      if (editingAyId) {
        await updateAcademicYearApi(editingAyId, payload);
        setToast(`Academic Year "${check.normalizedLabel}" updated.`);
      } else {
        await createAcademicYearApi(payload);
        setToast(`Academic Year "${check.normalizedLabel}" created.`);
      }
      setEditingAyId(null);
      setAyModalOpen(false);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save academic year.';
      setAyErrors({ form: msg });
      setToast(msg);
    } finally {
      setAySubmitting(false);
    }
  };

  const handleSetCurrentYear = async (yr: AcademicYear) => {
    try {
      await updateAcademicYearApi(yr.id, { isCurrent: true });
      await reloadAdminData();
      setToast(`Set "${yr.label}" as the Current Academic Year.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to switch current academic year.');
    }
  };

  const openSemesterModal = (existing?: { id: string; number: number; label: string }) => {
    if (existing) {
      setEditingSemester(existing);
      setSemNum(existing.number);
      setSemLabel(existing.label);
    } else {
      const nextNum = Math.min(12, Math.max(1, ...state.semesters.map((s) => s.number + 1)));
      setEditingSemester(null);
      setSemNum(nextNum);
      setSemLabel(`Semester ${nextNum}`);
    }
    setSemErrors({});
    setSemModalOpen(true);
  };

  const handleSaveSemester = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSemesterFields(
      { number: semNum, label: semLabel },
      { existingSemesters: state.semesters, editingId: editingSemester?.id }
    );
    if (!check.valid || !check.normalizedLabel) {
      setSemErrors(check.errors);
      return;
    }
    setSemErrors({});
    setSemSubmitting(true);
    try {
      if (editingSemester) {
        await updateSemesterApi(editingSemester.id, { label: check.normalizedLabel });
        setToast(`Updated Semester ${editingSemester.number} label to "${check.normalizedLabel}".`);
      } else {
        await createSemesterApi({ number: Number(semNum), label: check.normalizedLabel });
        setToast(`Created ${check.normalizedLabel}.`);
      }
      setSemModalOpen(false);
      setSemLabel('');
      setEditingSemester(null);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save semester.';
      setSemErrors({ form: msg });
      setToast(msg);
    } finally {
      setSemSubmitting(false);
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCourseFormFields(
      { code: courseCode, name: courseName, departmentId: courseDeptId },
      { existingCourses: state.courses, editingId: editingCourse?.id }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      setCourseErrors({ ...check.errors, form: 'Fix highlighted errors before saving course.' });
      return;
    }
    setCourseErrors({});
    setCourseSubmitting(true);
    try {
      if (editingCourse) {
        await updateCourseApi(editingCourse.id, {
          code: check.normalizedCode,
          name: check.normalizedName,
          departmentId: courseDeptId,
        });
        setToast(`Updated course ${check.normalizedCode}.`);
      } else {
        await createCourseApi({
          code: check.normalizedCode,
          name: check.normalizedName,
          departmentId: courseDeptId,
        });
        setToast(`Created course ${check.normalizedCode}.`);
      }
      setCourseModalOpen(false);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save course.';
      setCourseErrors({ form: msg });
      setToast(msg);
    } finally {
      setCourseSubmitting(false);
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateBranchFormFields(
      { code: branchCode, name: branchName, courseId: branchCourseId, departmentId: branchDeptId },
      { existingBranches: state.branches, editingId: editingBranch?.id }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      setBranchErrors({ ...check.errors, form: 'Fix highlighted errors before saving branch.' });
      return;
    }
    setBranchErrors({});
    setBranchSubmitting(true);
    try {
      if (editingBranch) {
        await updateBranchApi(editingBranch.id, {
          code: check.normalizedCode,
          name: check.normalizedName,
          courseId: branchCourseId,
          departmentId: branchDeptId,
        });
        setToast(`Updated branch ${check.normalizedCode}.`);
      } else {
        await createBranchApi({
          code: check.normalizedCode,
          name: check.normalizedName,
          courseId: branchCourseId,
          departmentId: branchDeptId,
        });
        setToast(`Created branch ${check.normalizedCode}.`);
      }
      setBranchModalOpen(false);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save branch.';
      setBranchErrors({ form: msg });
      setToast(msg);
    } finally {
      setBranchSubmitting(false);
    }
  };

  const handleSaveSections = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSectionBatchFields(
      { namesRaw: secNamesInput, branchId: secBranchId, semesterId: secSemId, academicYearId: secAyId },
      { existingBatches: state.batches, editingId: editingBatchId }
    );
    if (!check.valid || !check.normalizedNames) {
      setSecErrors({ ...check.errors, form: 'Fix highlighted errors before saving section(s).' });
      return;
    }
    setSecErrors({});
    setSecSubmitting(true);
    try {
      if (editingBatchId) {
        await updateBatchApi(editingBatchId, {
          name: check.normalizedNames[0],
          branchId: secBranchId,
          semesterId: secSemId,
          academicYearId: secAyId,
        });
        setToast(`Updated section "${check.normalizedNames[0]}".`);
      } else {
        await createBatchApi({
          names: check.normalizedNames,
          branchId: secBranchId,
          semesterId: secSemId,
          academicYearId: secAyId,
        });
        setToast(`Created ${check.normalizedNames.length} section(s): ${check.normalizedNames.join(', ')}.`);
      }
      setSecModalOpen(false);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save section(s).';
      setSecErrors({ form: msg, name: msg });
      setToast(msg);
    } finally {
      setSecSubmitting(false);
    }
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSubjectFormFields(
      {
        code: subCode,
        name: subName,
        branchId: subBranchId,
        semesterId: subSemId,
        credits: subCredits,
        maxMarks: subMaxMarks,
        isElective: subElective,
      },
      {
        existingSubjects: state.subjects,
        curriculumSemesters: state.curriculumSemesters,
        semesters: state.semesters,
        editingId: editingSubject?.id,
      }
    );
    if (!check.valid || !check.normalizedCode || !check.normalizedName) {
      setSubErrors({ ...check.errors, form: 'Fix highlighted errors before saving subject.' });
      return;
    }
    setSubErrors({});
    setSubSubmitting(true);
    try {
      const payload = {
        code: check.normalizedCode,
        name: check.normalizedName,
        credits: Number(subCredits),
        maxMarks: Number(subMaxMarks),
        branchId: subBranchId,
        semesterId: subSemId,
        isElective: subElective,
      };
      if (editingSubject) {
        await updateSubjectApi(editingSubject.id, payload);
        setToast(`Updated subject ${check.normalizedCode}.`);
      } else {
        await createSubjectApi(payload);
        setToast(`Created subject ${check.normalizedCode}.`);
      }
      setSubModalOpen(false);
      await reloadAdminData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save subject.';
      setSubErrors({ form: msg });
      setToast(msg);
    } finally {
      setSubSubmitting(false);
    }
  };

  const openCurriculumModal = () => {
    const defCourse = state.courses[0];
    const defBranch = state.branches.find((b) => !defCourse || b.courseId === defCourse.id) ?? state.branches[0];
    const defReg = regulations[0]?.code ?? 'R26';
    setCurrAyId(currentAyId);
    setCurrCourseId(defCourse?.id ?? '');
    setCurrBranchId(defBranch?.id ?? '');
    setCurrReg(defReg);
    setCurrName(
      defCourse && defBranch ? `${defCourse.code} ${defBranch.code} (${defReg})` : ''
    );
    setCurrErrors({});
    setCurrModalOpen(true);
  };

  const handleSaveCurriculumStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCurriculumStructureFields(
      {
        name: currName,
        academicYearId: currAyId,
        courseId: currCourseId,
        branchId: currBranchId,
        regulationName: currReg,
      },
      { existingStructures: state.curriculumStructures }
    );
    if (!check.valid || !check.normalizedName || !check.normalizedRegulation) {
      setCurrErrors({ ...check.errors, form: check.errors.form ?? 'Fix highlighted fields before creating structure.' });
      return;
    }
    setCurrErrors({});
    setCurrSubmitting(true);
    try {
      const created = await createCurriculumStructureApi({
        academicYearId: currAyId,
        courseId: currCourseId,
        branchId: currBranchId,
        regulationName: check.normalizedRegulation,
        name: check.normalizedName,
      });
      setCurrModalOpen(false);
      await reloadAdminData();
      if (created?.id) setSelectedCurrStructId(created.id);
      setToast(`Created curriculum structure "${check.normalizedName}" with Semesters 1–${state.semesters.length || 8}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create curriculum structure.';
      setCurrErrors({ form: msg });
      setToast(msg);
    } finally {
      setCurrSubmitting(false);
    }
  };

  const openEditCurSemModal = (cs: CurriculumSemester) => {
    setEditCurSem(cs);
    setCsType(cs.structureType);
    setCsMin(cs.minElectives || 1);
    setCsMax(cs.maxElectives || 2);
    setCsStart(cs.selectionStartDate ?? '');
    setCsEnd(cs.selectionEndDate ?? '');
    setCsDeadline(cs.changeDeadlineDate ?? '');
    setCsNotes(cs.notes ?? '');
    setCsErrors({});
  };

  const handleSaveCurSemRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCurSem) return;
    const check = validateCurriculumSemesterRuleFields({
      structureType: csType,
      minElectives: csMin,
      maxElectives: csMax,
      selectionStartDate: csStart || undefined,
      selectionEndDate: csEnd || undefined,
      changeDeadlineDate: csDeadline || undefined,
    });
    if (!check.valid) {
      setCsErrors({ ...check.errors, form: 'Fix highlighted validation errors before saving.' });
      return;
    }
    setCsSubmitting(true);
    try {
      await updateCurriculumSemesterApi(editCurSem.id, {
        structureType: csType,
        hasCoreSubjects: csType !== 'FINAL_YEAR',
        hasElectives: csType === 'ELECTIVE',
        hasMajorProject: csType === 'FINAL_YEAR',
        hasInternship: csType === 'FINAL_YEAR',
        minElectives: csType === 'ELECTIVE' ? Number(csMin) : 0,
        maxElectives: csType === 'ELECTIVE' ? Number(csMax) : 0,
        selectionStartDate: csStart.trim() || null,
        selectionEndDate: csEnd.trim() || null,
        changeDeadlineDate: csDeadline.trim() || null,
        notes: csNotes.trim() || null,
      });
      setEditCurSem(null);
      await reloadAdminData();
      setToast(`Updated rules for Semester ${editCurSem.semesterNumber}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update curriculum semester.';
      setCsErrors({ form: msg });
      setToast(msg);
    } finally {
      setCsSubmitting(false);
    }
  };

  // ---- Top KPI Summary Values (Single-Stat, Sub-tab Specific) ----
  const activeDeptCount = activeDepts.length;
  const deptWithHodCount = activeDepts.filter((d) =>
    state.faculty.some((f) => f.departmentId === d.id && f.status === 'Active' && f.isDepartmentHead)
  ).length;
  const activeFacultyCount = state.faculty.filter((f) => f.status === 'Active').length;
  const activeStudentCount = state.students.filter((s) => s.status === 'Active').length;
  const activeAyLabel = state.academicYears.find((a) => a.isCurrent)?.label ?? 'Not Set';
  const sem8SubmissionCount = (state.majorProjects ?? []).length + (state.internshipRecords ?? []).length;
  const availableRooms = state.examRooms.filter((r) => r.status === 'Available');
  const maintenanceRoomCount = state.examRooms.filter((r) => r.status === 'Maintenance').length;
  const totalAvailableSeats = availableRooms.reduce((sum, r) => sum + r.capacity, 0);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Academic Configuration & Structure"
        description="End-to-end academic hierarchy: Departments → Courses → Branches → Academic Years → Years & Semesters → Sections → Subjects, Electives & Exam Rooms."
      />

      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xs">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onSubTabChange(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              subTab === t.id
                ? 'bg-[#14233C] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'departments' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            tag="Org Units"
            label="Active Departments"
            value={activeDeptCount}
            accent="blue"
            icon={<Building className="h-5 w-5" />}
          />
          <StatCard
            tag="Leadership"
            label="Assigned HODs"
            value={deptWithHodCount}
            accent="green"
            icon={<UserCheck className="h-5 w-5" />}
          />
          <StatCard
            tag="Roster"
            label="Active Faculty"
            value={activeFacultyCount}
            accent="cyan"
            icon={<CheckCircle2 className="h-5 w-5" />}
          />
          <StatCard
            tag="Enrolled"
            label="Active Students"
            value={activeStudentCount}
            accent="amber"
            icon={<Layers className="h-5 w-5" />}
          />
        </div>
      )}

      {subTab === 'programs' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            tag="Session"
            label="Current Academic Year"
            value={activeAyLabel}
            accent="blue"
            icon={<Layers className="h-5 w-5" />}
          />
          <StatCard
            tag="Programmes"
            label="Total Courses"
            value={state.courses.length}
            accent="green"
            icon={<BookOpen className="h-5 w-5" />}
          />
          <StatCard
            tag="Specializations"
            label="Total Branches"
            value={state.branches.length}
            accent="cyan"
            icon={<GitBranch className="h-5 w-5" />}
          />
          <StatCard
            tag="Cohorts"
            label="Total Sections"
            value={state.batches.length}
            accent="amber"
            icon={<Building className="h-5 w-5" />}
          />
        </div>
      )}

      {subTab === 'curriculum' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            tag="Registry"
            label="Total Subjects"
            value={state.subjects.length}
            accent="blue"
            icon={<BookOpen className="h-5 w-5" />}
            onClick={() => setCurrFocus('subjects')}
          />
          <StatCard
            tag="Blueprints"
            label="Curriculum Structures"
            value={(state.curriculumStructures ?? []).length}
            accent="cyan"
            icon={<Layers className="h-5 w-5" />}
            onClick={() => setCurrFocus('structure')}
          />
          <StatCard
            tag="Sem 5–7"
            label="Elective Groups"
            value={(state.electiveGroups ?? []).length}
            accent="amber"
            icon={<GitBranch className="h-5 w-5" />}
            onClick={() => setCurrFocus('electives')}
          />
          <StatCard
            tag="Sem 8"
            label="Capstone Submissions"
            value={sem8SubmissionCount}
            accent="green"
            icon={<CheckCircle2 className="h-5 w-5" />}
            onClick={() => setCurrFocus('capstone')}
          />
        </div>
      )}

      {subTab === 'rooms' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            tag="Campuses"
            label="Exam Centres"
            value={examCentres.length}
            accent="blue"
            icon={<Building className="h-5 w-5" />}
          />
          <StatCard
            tag="Halls"
            label="Available Rooms"
            value={availableRooms.length}
            accent="green"
            icon={<DoorOpen className="h-5 w-5" />}
          />
          <StatCard
            tag="Seating"
            label="Total Seat Capacity"
            value={totalAvailableSeats}
            accent="cyan"
            icon={<Layers className="h-5 w-5" />}
          />
          <StatCard
            tag="Maintenance"
            label="Rooms on Hold"
            value={maintenanceRoomCount}
            accent="amber"
            icon={<AlertTriangle className="h-5 w-5" />}
          />
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 1: DEPARTMENTS                                            */}
      {/* ================================================================= */}
      {subTab === 'departments' && (() => {
        const dq = deptSearch.trim().toLowerCase();
        const deptStats = state.departments.map((d) => {
          const deptFaculty = state.faculty.filter((f) => f.departmentId === d.id);
          const hods = deptFaculty.filter((f) => f.isDepartmentHead && f.status === 'Active');
          const deptCourses = state.courses.filter((c) => c.departmentId === d.id);
          const deptBranches = state.branches.filter((b) => b.departmentId === d.id);
          const studentsCount = state.students.filter((s) => s.departmentId === d.id && s.status === 'Active').length;
          return {
            dept: d,
            hods,
            facultyCount: deptFaculty.filter((f) => f.status === 'Active').length,
            deptCourses,
            deptBranches,
            studentsCount,
          };
        });
        const filteredDepts = deptStats.filter(({ dept, hods, deptBranches }) => {
          const matchStatus = deptStatusFilter === 'all' || dept.status === deptStatusFilter;
          const matchQuery =
            !dq ||
            dept.code.toLowerCase().includes(dq) ||
            dept.name.toLowerCase().includes(dq) ||
            hods.some((h) => h.name.toLowerCase().includes(dq)) ||
            deptBranches.some((b) => b.code.toLowerCase().includes(dq) || b.name.toLowerCase().includes(dq));
          return matchStatus && matchQuery;
        });
        const safeDeptPage = Math.min(deptPage, Math.max(1, Math.ceil(filteredDepts.length / deptPageSize)));
        const pagedDepts = filteredDepts.slice((safeDeptPage - 1) * deptPageSize, safeDeptPage * deptPageSize);

        return (
          <Card
            title="Department Directory"
            topAccent="blue"
            subtitle={`Showing ${pagedDepts.length} of ${filteredDepts.length} matching department(s)`}
            action={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="search"
                  value={deptSearch}
                  onChange={(e) => {
                    setDeptSearch(e.target.value);
                    setDeptPage(1);
                  }}
                  placeholder="Search code, name, branch, or HOD..."
                  className="w-full sm:w-56 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
                <Select
                  value={deptStatusFilter}
                  onChange={(e) => {
                    setDeptStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive');
                    setDeptPage(1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="all">All Status</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </Select>
                <button
                  type="button"
                  onClick={() => {
                    setNewDeptCode('');
                    setNewDeptName('');
                    setDeptFormErrors({});
                    setAddDeptOpen(true);
                  }}
                  className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                >
                  + Add Department
                </button>
              </div>
            }
          >
            {filteredDepts.length === 0 ? (
              <EmptyState title="No matching departments" description="Try clearing the search query or add a department." />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {pagedDepts.map(({ dept, hods, facultyCount, deptCourses, deptBranches, studentsCount }) => {
                    const shownBranches = deptBranches.slice(0, 3);
                    const extraBranches = deptBranches.length - shownBranches.length;
                    return (
                      <div key={dept.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-slate-300 transition">
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex items-center rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0052CC]">
                                  {dept.code}
                                </span>
                                <Badge tone={dept.status === 'Active' ? 'green' : 'red'}>{dept.status}</Badge>
                              </div>
                              <h4 className="mt-2 text-sm font-semibold text-slate-900 line-clamp-2 leading-snug" title={dept.name}>
                                {dept.name}
                              </h4>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditDepartmentModal(dept)}
                                className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-50"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openDeleteConfirm({
                                    entityLabel: 'Department',
                                    itemTitle: `${dept.code} — ${dept.name}`,
                                    onConfirm: async () => {
                                      await deleteDepartmentApi(dept.id);
                                      await reloadAdminData();
                                      setToast(`Deleted department ${dept.code}.`);
                                    },
                                  })
                                }
                                title="Delete unused department"
                                className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px]">
                            <span className="text-slate-500">HOD: </span>
                            {hods.length > 0 ? (
                              <strong className="text-slate-900">{hods.map((h) => h.name).join(', ')}</strong>
                            ) : (
                              <span className="text-amber-700 font-medium">Unassigned</span>
                            )}
                          </div>

                          <div className="min-h-[26px] flex flex-wrap items-center gap-1.5 text-[11px]">
                            {deptBranches.length > 0 ? (
                              <>
                                {shownBranches.map((b) => (
                                  <span key={b.id} title={b.name} className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                    {b.code}
                                  </span>
                                ))}
                                {extraBranches > 0 && <span className="text-[10px] font-medium text-slate-500">+{extraBranches} more</span>}
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">No branches linked yet</span>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 space-y-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[11px]">
                            <div className="rounded-lg border border-slate-100 bg-slate-50/60 py-1.5">
                              <p className="font-bold text-slate-900">{deptCourses.length}</p>
                              <p className="text-[10px] text-slate-500">Courses</p>
                            </div>
                            <div className="rounded-lg border border-slate-100 bg-slate-50/60 py-1.5">
                              <p className="font-bold text-slate-900">{deptBranches.length}</p>
                              <p className="text-[10px] text-slate-500">Branches</p>
                            </div>
                            <div className="rounded-lg border border-slate-100 bg-slate-50/60 py-1.5">
                              <p className="font-bold text-slate-900">{facultyCount}</p>
                              <p className="text-[10px] text-slate-500">Faculty</p>
                            </div>
                            <div className="rounded-lg border border-slate-100 bg-slate-50/60 py-1.5">
                              <p className="font-bold text-slate-900">{studentsCount}</p>
                              <p className="text-[10px] text-slate-500">Students</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
                            <button type="button" onClick={() => onViewDepartmentFaculty(dept.id)} className="font-semibold text-[#0052CC] hover:underline">
                              View Faculty ({facultyCount})
                            </button>
                            <button
                              type="button"
                              onClick={() => onViewDepartmentStudents(dept.id, deptBranches.length === 1 ? deptBranches[0].id : undefined)}
                              className="font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                            >
                              View Students ({studentsCount})
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <PaginationBar
                  page={safeDeptPage}
                  pageSize={deptPageSize}
                  total={filteredDepts.length}
                  itemLabel="department(s)"
                  onPageChange={setDeptPage}
                  onPageSizeChange={setDeptPageSize}
                />
              </>
            )}
          </Card>
        );
      })()}

      {/* ================================================================= */}
      {/* SUB-TAB 2: COURSES, BRANCHES & SECTIONS                           */}
      {/* ================================================================= */}
      {subTab === 'programs' && (() => {
        const cq = courseSearch.trim().toLowerCase();
        const filteredCourses = state.courses.filter((c) => {
          const matchDept = !courseDeptFilter || c.departmentId === courseDeptFilter;
          if (!matchDept) return false;
          if (!cq) return true;
          const dept = state.departments.find((d) => d.id === c.departmentId);
          return c.code.toLowerCase().includes(cq) || c.name.toLowerCase().includes(cq) || (dept?.code.toLowerCase().includes(cq) ?? false);
        });
        const safeCoursePage = Math.min(coursePage, Math.max(1, Math.ceil(filteredCourses.length / coursePageSize)));
        const pagedCourses = filteredCourses.slice((safeCoursePage - 1) * coursePageSize, safeCoursePage * coursePageSize);

        const bq = branchSearch.trim().toLowerCase();
        const filteredBranches = state.branches.filter((b) => {
          const matchDept = !branchDeptFilter || b.departmentId === branchDeptFilter;
          const crs = state.courses.find((c) => c.id === b.courseId);
          const matchQ = !bq || b.code.toLowerCase().includes(bq) || b.name.toLowerCase().includes(bq) || (crs?.code.toLowerCase().includes(bq) ?? false);
          return matchDept && matchQ;
        });
        const safeBranchPage = Math.min(branchPage, Math.max(1, Math.ceil(filteredBranches.length / branchPageSize)));
        const pagedBranches = filteredBranches.slice((safeBranchPage - 1) * branchPageSize, safeBranchPage * branchPageSize);

        // Cascading Section / Batch Filters
        const sq = secSearch.trim().toLowerCase();
        const filteredSections = state.batches.filter((bt) => {
          const br = state.branches.find((b) => b.id === bt.branchId);
          if (secDeptFilter && br?.departmentId !== secDeptFilter) return false;
          if (secCourseFilter && br?.courseId !== secCourseFilter) return false;
          if (secBranchFilter && bt.branchId !== secBranchFilter) return false;
          if (secAyFilter && bt.academicYearId !== secAyFilter) return false;
          if (secSemFilter && bt.semesterId !== secSemFilter) return false;
          if (sq && !bt.name.toLowerCase().includes(sq) && !(br?.code.toLowerCase().includes(sq) ?? false)) return false;
          return true;
        });
        const safeSecPage = Math.min(secPage, Math.max(1, Math.ceil(filteredSections.length / secPageSize)));
        const pagedSections = filteredSections.slice((safeSecPage - 1) * secPageSize, safeSecPage * secPageSize);

        const cascadeDept = state.departments.find((d) => d.id === secDeptFilter)?.code;
        const cascadeCourse = state.courses.find((c) => c.id === secCourseFilter)?.code;
        const cascadeBranch = state.branches.find((b) => b.id === secBranchFilter)?.code;
        const cascadeAy = state.academicYears.find((a) => a.id === secAyFilter)?.label;
        const cascadeSemObj = state.semesters.find((s) => s.id === secSemFilter);
        const hasAnySecFilter = Boolean(secDeptFilter || secCourseFilter || secBranchFilter || secAyFilter || secSemFilter || secSearch);

        return (
          <div className="space-y-6">
            {/* Row 1: Academic Years & Semesters */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <Card
                className="lg:col-span-5 h-full"
                title="Academic Years / Intake Sessions"
                topAccent="blue"
                subtitle="Institutional sessions & Current year toggle."
                action={
                  <button
                    type="button"
                    onClick={() => openAcademicYearModal()}
                    className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Add Year
                  </button>
                }
              >
                {state.academicYears.length === 0 ? (
                  <EmptyState title="No academic years" description="Create an academic year (e.g. 2026-2027) above." />
                ) : (
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Academic Year</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Sections</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {state.academicYears.map((ay) => (
                        <tr key={ay.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-mono font-semibold text-slate-900">{ay.label}</p>
                            {(ay.startDate || ay.endDate) && (
                              <p className="text-[10px] font-mono text-slate-500">
                                {ay.startDate ?? '?'} → {ay.endDate ?? '?'}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            {ay.isCurrent ? <Badge tone="green">Current</Badge> : <Badge tone="slate">Session</Badge>}
                          </td>
                          <td className="px-4 py-2.5 text-right font-medium">{state.batches.filter((b) => b.academicYearId === ay.id).length}</td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {!ay.isCurrent ? (
                                <button
                                  type="button"
                                  onClick={() => handleSetCurrentYear(ay)}
                                  className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                                >
                                  Set Current
                                </button>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700">Active</span>
                              )}
                              <button
                                type="button"
                                onClick={() => openAcademicYearModal(ay)}
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Configure
                              </button>
                              <button
                                type="button"
                                disabled={ay.isCurrent}
                                title={ay.isCurrent ? 'Switch active year before deleting' : 'Delete unused academic year'}
                                onClick={() =>
                                  openDeleteConfirm({
                                    entityLabel: 'Academic Year',
                                    itemTitle: ay.label,
                                    onConfirm: async () => {
                                      await deleteAcademicYearApi(ay.id);
                                      await reloadAdminData();
                                      setToast(`Deleted academic year ${ay.label}.`);
                                    },
                                  })
                                }
                                className="inline-flex items-center justify-center rounded border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </Card>

              <Card
                className="lg:col-span-7 h-full"
                title="Semesters & Derived Study Years"
                topAccent="cyan"
                subtitle="Study Years (1st–4th Year) derive automatically from Semester numbers."
                action={
                  <button
                    type="button"
                    onClick={() => openSemesterModal()}
                    className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Add Semester
                  </button>
                }
              >
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Derived Study Year</th>
                      <th className="px-4 py-2">Sem #</th>
                      <th className="px-4 py-2">Label</th>
                      <th className="px-4 py-2 text-right">Sections</th>
                      <th className="px-4 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {state.semesters
                      .slice()
                      .sort((a, b) => a.number - b.number)
                      .map((s) => {
                        const secCount = state.batches.filter((b) => b.semesterId === s.id).length;
                        const subCount = state.subjects.filter((sub) => sub.semesterId === s.id).length;
                        const stuCount = state.students.filter((stu) => stu.semesterId === s.id).length;
                        const inUseCount = secCount + subCount + stuCount;
                        return (
                          <tr key={s.id}>
                            <td className="px-4 py-2"><Badge tone="blue">{formatDerivedAcademicYear(s.number)}</Badge></td>
                            <td className="px-4 py-2 font-mono font-semibold text-slate-700">S{s.number}</td>
                            <td className="px-4 py-2 font-medium text-slate-900">{s.label}</td>
                            <td className="px-4 py-2 text-right font-medium">{secCount}</td>
                            <td className="px-4 py-2 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => openSemesterModal(s)}
                                className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={inUseCount > 0}
                                title={
                                  inUseCount > 0
                                    ? `Cannot delete: ${secCount} section(s), ${subCount} subject(s), ${stuCount} student(s) linked`
                                    : 'Delete unused semester'
                                }
                                onClick={() =>
                                  openDeleteConfirm({
                                    entityLabel: 'Semester',
                                    itemTitle: `S${s.number} — ${s.label}`,
                                    onConfirm: async () => {
                                      await deleteSemesterApi(s.id);
                                      await reloadAdminData();
                                      setToast(`Deleted ${s.label}.`);
                                    },
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </TableWrap>
              </Card>
            </div>

            {/* Row 2: Courses & Branches (Stacked full-width cards so multi-column tables and actions never clip at 1440px) */}
            <div className="grid grid-cols-1 gap-6 items-stretch">
              <Card
                className="h-full"
                title="Courses / Programmes"
                topAccent="blue"
                subtitle="Degree frameworks (B.Tech, M.Tech, MBA) linked to departments."
                action={
                  <button
                    type="button"
                    onClick={() => openCourseModal()}
                    className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Add Course
                  </button>
                }
              >
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    id="course-search"
                    name="courseSearch"
                    aria-label="Search courses by code or name"
                    type="search"
                    value={courseSearch}
                    onChange={(e) => {
                      setCourseSearch(e.target.value);
                      setCoursePage(1);
                    }}
                    placeholder="Search course code or name..."
                    className="w-full sm:w-auto sm:flex-1 sm:min-w-[160px] min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                  <Select
                    id="course-dept-filter"
                    aria-label="Filter courses by department"
                    value={courseDeptFilter}
                    onChange={(e) => {
                      setCourseDeptFilter(e.target.value);
                      setCoursePage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">All Depts</option>
                    {state.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </Select>
                  {(courseSearch || courseDeptFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCourseSearch('');
                        setCourseDeptFilter('');
                        setCoursePage(1);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {filteredCourses.length === 0 ? (
                  <EmptyState title="No matching courses" description="Create a course above or clear filters." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2">Code</th>
                          <th className="px-4 py-2">Course Name</th>
                          <th className="px-4 py-2">Dept</th>
                          <th className="px-4 py-2 text-right">Branches</th>
                          <th className="px-4 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedCourses.map((c) => {
                          const dept = state.departments.find((d) => d.id === c.departmentId);
                          const brCount = state.branches.filter((b) => b.courseId === c.id).length;
                          return (
                            <tr key={c.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#0052CC]">{c.code}</td>
                              <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                              <td className="px-4 py-2.5 font-mono text-slate-600">{dept?.code ?? '—'}</td>
                              <td className="px-4 py-2.5 text-right"><Badge tone="slate">{brCount}</Badge></td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openCourseModal(c)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={brCount > 0}
                                  title={brCount > 0 ? `Cannot delete: ${brCount} branch(es) linked` : 'Delete unused course'}
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Course',
                                      itemTitle: `${c.code} — ${c.name}`,
                                      onConfirm: async () => {
                                        await deleteCourseApi(c.id);
                                        await reloadAdminData();
                                        setToast(`Deleted course ${c.code}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeCoursePage}
                      pageSize={coursePageSize}
                      total={filteredCourses.length}
                      itemLabel="course(s)"
                      onPageChange={setCoursePage}
                      onPageSizeChange={setCoursePageSize}
                    />
                  </>
                )}
              </Card>

              <Card
                className="h-full"
                title="Branches / Specializations"
                topAccent="cyan"
                subtitle="Curriculum tracks linking Course + Department."
                action={
                  <button
                    type="button"
                    onClick={() => openBranchModal()}
                    className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Add Branch
                  </button>
                }
              >
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    id="branch-search"
                    name="branchSearch"
                    aria-label="Search branches by code or name"
                    type="search"
                    value={branchSearch}
                    onChange={(e) => {
                      setBranchSearch(e.target.value);
                      setBranchPage(1);
                    }}
                    placeholder="Search branch code or name..."
                    className="w-full sm:w-auto sm:flex-1 sm:min-w-[160px] min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                  <Select
                    id="branch-dept-filter"
                    aria-label="Filter branches by department"
                    value={branchDeptFilter}
                    onChange={(e) => {
                      setBranchDeptFilter(e.target.value);
                      setBranchPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">All Depts</option>
                    {state.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </Select>
                  {(branchSearch || branchDeptFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setBranchSearch('');
                        setBranchDeptFilter('');
                        setBranchPage(1);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {filteredBranches.length === 0 ? (
                  <EmptyState title="No matching branches" description="Create a branch or clear filters." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2">Code</th>
                          <th className="px-4 py-2">Branch Name</th>
                          <th className="px-4 py-2">Course · Dept</th>
                          <th className="px-4 py-2 text-right">Sections</th>
                          <th className="px-4 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedBranches.map((b) => {
                          const crs = state.courses.find((c) => c.id === b.courseId);
                          const dept = state.departments.find((d) => d.id === b.departmentId);
                          const secCount = state.batches.filter((bt) => bt.branchId === b.id).length;
                          return (
                            <tr key={b.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#0052CC]">{b.code}</td>
                              <td className="px-4 py-2.5 font-medium text-slate-900">{b.name}</td>
                              <td className="px-4 py-2.5 text-slate-600">{crs?.code ?? '—'} · <span className="font-mono">{dept?.code ?? '—'}</span></td>
                              <td className="px-4 py-2.5 text-right"><Badge tone="slate">{secCount}</Badge></td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openBranchModal(b)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={secCount > 0}
                                  title={secCount > 0 ? `Cannot delete: ${secCount} section(s) linked` : 'Delete unused branch'}
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Branch',
                                      itemTitle: `${b.code} — ${b.name}`,
                                      onConfirm: async () => {
                                        await deleteBranchApi(b.id);
                                        await reloadAdminData();
                                        setToast(`Deleted branch ${b.code}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeBranchPage}
                      pageSize={branchPageSize}
                      total={filteredBranches.length}
                      itemLabel="branch(es)"
                      onPageChange={setBranchPage}
                      onPageSizeChange={setBranchPageSize}
                    />
                  </>
                )}
              </Card>
            </div>

            {/* Row 3: Sections / Batches Directory with Cascading Hierarchy Filters */}
            <Card
              title="Sections & Batches"
              topAccent="green"
              subtitle="Year → Semester → Section cohorts used by Student Admissions, Attendance, Timetables, and Faculty Allocations."
              action={
                <button
                  type="button"
                  onClick={() => openSectionModal()}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shrink-0"
                >
                  + Quick Create Sections
                </button>
              }
            >
              <div className="space-y-4">
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[#0052CC]">Hierarchy Path:</span>
                    <span>College</span>
                    <span>›</span>
                    <strong>{cascadeDept ?? 'All Departments'}</strong>
                    <span>›</span>
                    <strong>{cascadeCourse ?? 'All Courses'}</strong>
                    <span>›</span>
                    <strong>{cascadeBranch ?? 'All Branches'}</strong>
                    <span>›</span>
                    <strong>{cascadeAy ?? 'All Academic Years'}</strong>
                    <span>›</span>
                    <strong>
                      {cascadeSemObj
                        ? `${formatDerivedAcademicYear(cascadeSemObj.number)} · ${cascadeSemObj.label}`
                        : 'All Years & Semesters'}
                    </strong>
                  </div>
                  {hasAnySecFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setSecDeptFilter('');
                        setSecCourseFilter('');
                        setSecBranchFilter('');
                        setSecAyFilter('');
                        setSecSemFilter('');
                        setSecSearch('');
                        setSecPage(1);
                      }}
                      className="rounded border border-blue-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-50"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <Select
                      value={secDeptFilter}
                      onChange={(e) => {
                        setSecDeptFilter(e.target.value);
                        setSecBranchFilter('');
                        setSecPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Departments</option>
                      {state.departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                    </Select>
                    <Select
                      value={secCourseFilter}
                      onChange={(e) => {
                        setSecCourseFilter(e.target.value);
                        setSecBranchFilter('');
                        setSecPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Courses</option>
                      {state.courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                    </Select>
                    <Select
                      value={secBranchFilter}
                      onChange={(e) => {
                        setSecBranchFilter(e.target.value);
                        setSecPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Branches</option>
                      {state.branches
                        .filter((b) => (!secDeptFilter || b.departmentId === secDeptFilter) && (!secCourseFilter || b.courseId === secCourseFilter))
                        .map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </Select>
                    <Select
                      value={secAyFilter}
                      onChange={(e) => {
                        setSecAyFilter(e.target.value);
                        setSecPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Academic Years</option>
                      {state.academicYears.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                    </Select>
                    <Select
                      value={secSemFilter}
                      onChange={(e) => {
                        setSecSemFilter(e.target.value);
                        setSecPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Years / Semesters</option>
                      {state.semesters
                        .slice()
                        .sort((a, b) => a.number - b.number)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {formatDerivedAcademicYear(s.number)} · {s.label}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="search"
                      value={secSearch}
                      onChange={(e) => {
                        setSecSearch(e.target.value);
                        setSecPage(1);
                      }}
                      placeholder="Search section / batch name or branch code..."
                      className="w-full sm:max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                    />
                  </div>
                </div>

                {filteredSections.length === 0 ? (
                  <EmptyState title="No sections / batches match filters" description="Click + Quick Create Sections to add sections like Sec A, Sec B, Sec C." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Section / Batch</th>
                          <th className="px-4 py-2.5">Course · Branch · Dept</th>
                          <th className="px-4 py-2.5">Academic Year</th>
                          <th className="px-4 py-2.5">Study Year · Semester</th>
                          <th className="px-4 py-2.5 text-right">Active Students</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedSections.map((bt) => {
                          const br = state.branches.find((b) => b.id === bt.branchId);
                          const crs = state.courses.find((c) => c.id === br?.courseId);
                          const dept = state.departments.find((d) => d.id === br?.departmentId);
                          const ay = state.academicYears.find((a) => a.id === bt.academicYearId);
                          const sem = state.semesters.find((s) => s.id === bt.semesterId);
                          const stuCount = state.students.filter((s) => s.batchId === bt.id && s.status === 'Active').length;
                          return (
                            <tr key={bt.id}>
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{bt.name}</td>
                              <td className="px-4 py-2.5">
                                <span className="font-semibold text-slate-800">{crs?.code ?? '—'}</span> ·{' '}
                                <span className="font-mono font-semibold text-[#0052CC]">{br?.code ?? '—'}</span>{' '}
                                <span className="font-mono text-slate-500">({dept?.code ?? '—'})</span>
                              </td>
                              <td className="px-4 py-2.5 font-mono">{ay?.label ?? '—'}</td>
                              <td className="px-4 py-2.5">
                                {sem ? (
                                  <>
                                    <Badge tone="blue">{formatDerivedAcademicYear(sem.number)}</Badge>{' '}
                                    <span className="ml-1 text-slate-700">{sem.label}</span>
                                  </>
                                ) : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold">{stuCount}</td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openSectionModal(bt)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Rename / Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={stuCount > 0}
                                  title={stuCount > 0 ? `Cannot delete: ${stuCount} active student(s) enrolled` : 'Delete unused section / batch'}
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Section / Batch',
                                      itemTitle: `${bt.name} (${br?.code ?? ''} · ${ay?.label ?? ''})`,
                                      onConfirm: async () => {
                                        await deleteBatchApi(bt.id);
                                        await reloadAdminData();
                                        setToast(`Deleted section ${bt.name}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeSecPage}
                      pageSize={secPageSize}
                      total={filteredSections.length}
                      itemLabel="section(s)"
                      onPageChange={setSecPage}
                      onPageSizeChange={setSecPageSize}
                    />
                  </>
                )}
              </div>
            </Card>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* SUB-TAB 3: SUBJECTS, CURRICULUM & SEM 5-8                         */}
      {/* ================================================================= */}
      {subTab === 'curriculum' && (() => {
        const subQ = subSearch.trim().toLowerCase();
        const filteredSubjects = state.subjects.filter((s) => {
          const br = state.branches.find((b) => b.id === s.branchId);
          if (subCourseFilter && br?.courseId !== subCourseFilter) return false;
          if (subBranchFilter && s.branchId !== subBranchFilter) return false;
          if (subSemFilter && s.semesterId !== subSemFilter) return false;
          if (subTypeFilter === 'core' && s.isElective) return false;
          if (subTypeFilter === 'elective' && !s.isElective) return false;
          if (subQ && !s.code.toLowerCase().includes(subQ) && !s.name.toLowerCase().includes(subQ)) return false;
          return true;
        });
        const coreCount = state.subjects.filter((s) => !s.isElective).length;
        const electiveCount = state.subjects.filter((s) => s.isElective).length;
        const safeSubPage = Math.min(subPage, Math.max(1, Math.ceil(filteredSubjects.length / subPageSize)));
        const pagedSubjects = filteredSubjects.slice((safeSubPage - 1) * subPageSize, safeSubPage * subPageSize);
        const activeFacultyList = state.faculty.filter((f) => f.status === 'Active');

        const structures = state.curriculumStructures ?? [];
        const activeStruct = structures.find((cs) => cs.id === selectedCurrStructId) ?? structures[0] ?? null;
        const structSemesters = (state.curriculumSemesters ?? [])
          .filter((cs) => !activeStruct || cs.curriculumStructureId === activeStruct.id)
          .slice()
          .sort((a, b) => a.semesterNumber - b.semesterNumber);
        const electiveCurSemesters = (state.curriculumSemesters ?? []).filter((cs) => cs.hasElectives);
        const pendingElecCount = (state.studentElectiveSelections ?? []).filter((s) => s.status === 'Submitted').length;

        const cq = capSearch.trim().toLowerCase();
        const filteredProjects = (state.majorProjects ?? []).filter((p) => {
          if (capStatusFilter !== 'all' && p.status !== capStatusFilter) return false;
          if (!cq) return true;
          const stu = state.students.find((s) => s.id === p.studentId);
          return (
            p.title.toLowerCase().includes(cq) ||
            (stu?.name.toLowerCase().includes(cq) ?? false) ||
            (stu?.rollNumber.toLowerCase().includes(cq) ?? false)
          );
        });
        const filteredInternships = (state.internshipRecords ?? []).filter((i) => {
          if (capStatusFilter !== 'all' && i.status !== capStatusFilter) return false;
          if (!cq) return true;
          const stu = state.students.find((s) => s.id === i.studentId);
          return (
            i.organizationName.toLowerCase().includes(cq) ||
            i.roleTitle.toLowerCase().includes(cq) ||
            (stu?.name.toLowerCase().includes(cq) ?? false) ||
            (stu?.rollNumber.toLowerCase().includes(cq) ?? false)
          );
        });
        const safeProjPage = Math.min(projPage, Math.max(1, Math.ceil(filteredProjects.length / projPageSize)));
        const pagedProjects = filteredProjects.slice((safeProjPage - 1) * projPageSize, safeProjPage * projPageSize);
        const safeInternPage = Math.min(internPage, Math.max(1, Math.ceil(filteredInternships.length / internPageSize)));
        const pagedInternships = filteredInternships.slice((safeInternPage - 1) * internPageSize, safeInternPage * internPageSize);

        return (
          <div className="space-y-6">
            {/* In-Tab Section Focus Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Show All Sections' },
                    { id: 'subjects', label: `Subjects (${state.subjects.length})` },
                    { id: 'structure', label: `Curriculum & Regulations (${structures.length})` },
                    { id: 'electives', label: `Sem 5–7 Electives (${(state.electiveGroups ?? []).length})` },
                    { id: 'capstone', label: `Sem 8 Capstone (${(state.majorProjects ?? []).length + (state.internshipRecords ?? []).length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrFocus(item.id)}
                    className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                      currFocus === item.id
                        ? 'bg-[#0061F2] text-white shadow-xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {pendingElectiveReqsCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenRequestQueue}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100"
                >
                  {pendingElectiveReqsCount} Pending Change Req(s) →
                </button>
              )}
            </div>

            {/* Master Subjects Registry & Management */}
            {(currFocus === 'all' || currFocus === 'subjects') && (
              <Card
                title="Master Subjects & Electives Registry"
                topAccent="blue"
                subtitle={`Showing ${pagedSubjects.length} of ${filteredSubjects.length} subject(s) · Electives restricted to Semesters 5–7.`}
                action={
                  <button
                    type="button"
                    onClick={() => openSubjectModal()}
                    className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Add Subject / Elective
                  </button>
                }
              >
                <div className="mb-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                      {(
                        [
                          { id: 'all', label: `All (${state.subjects.length})` },
                          { id: 'core', label: `Core (${coreCount})` },
                          { id: 'elective', label: `Electives (${electiveCount})` },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSubTypeFilter(t.id);
                            setSubPage(1);
                          }}
                          className={`rounded-md px-3 py-1 font-semibold transition ${
                            subTypeFilter === t.id
                              ? 'bg-white text-[#0052CC] shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {(subSearch || subCourseFilter || subBranchFilter || subSemFilter || subTypeFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubSearch('');
                          setSubCourseFilter('');
                          setSubBranchFilter('');
                          setSubSemFilter('');
                          setSubTypeFilter('all');
                          setSubPage(1);
                        }}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Clear Filters
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <input
                      type="search"
                      value={subSearch}
                      onChange={(e) => {
                        setSubSearch(e.target.value);
                        setSubPage(1);
                      }}
                      placeholder="Search subject code or name..."
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <Select
                      value={subCourseFilter}
                      onChange={(e) => {
                        setSubCourseFilter(e.target.value);
                        setSubBranchFilter('');
                        setSubPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Courses</option>
                      {state.courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                    </Select>
                    <Select
                      value={subBranchFilter}
                      onChange={(e) => {
                        setSubBranchFilter(e.target.value);
                        setSubPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Branches</option>
                      {state.branches
                        .filter((b) => !subCourseFilter || b.courseId === subCourseFilter)
                        .map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                    </Select>
                    <Select
                      value={subSemFilter}
                      onChange={(e) => {
                        setSubSemFilter(e.target.value);
                        setSubPage(1);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Years / Semesters</option>
                      {state.semesters
                        .slice()
                        .sort((a, b) => a.number - b.number)
                        .map((s) => (
                          <option key={s.id} value={s.id}>{formatDerivedAcademicYear(s.number)} · {s.label}</option>
                        ))}
                    </Select>
                  </div>
                </div>

                {filteredSubjects.length === 0 ? (
                  <EmptyState title="No matching subjects" description="Clear filters or create a subject above." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Code</th>
                          <th className="px-4 py-2.5">Subject Name</th>
                          <th className="px-4 py-2.5">Course · Branch</th>
                          <th className="px-4 py-2.5">Year · Semester</th>
                          <th className="px-4 py-2.5">Category</th>
                          <th className="px-4 py-2.5 text-right">Credits / Max</th>
                          <th className="px-4 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedSubjects.map((sub) => {
                          const br = state.branches.find((b) => b.id === sub.branchId);
                          const crs = state.courses.find((c) => c.id === br?.courseId);
                          const sem = state.semesters.find((s) => s.id === sub.semesterId);
                          return (
                            <tr key={sub.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#0052CC]">{sub.code}</td>
                              <td className="px-4 py-2.5 font-medium text-slate-900">{sub.name}</td>
                              <td className="px-4 py-2.5 text-slate-600">
                                <span className="font-semibold text-slate-800">{crs?.code ?? '—'}</span> ·{' '}
                                <span className="font-mono">{br?.code ?? '—'}</span>
                              </td>
                              <td className="px-4 py-2.5">
                                {sem ? (
                                  <div className="flex items-center gap-1.5">
                                    <Badge tone="blue">{formatDerivedAcademicYear(sem.number)}</Badge>
                                    <span className="text-slate-700">{sem.label}</span>
                                  </div>
                                ) : '—'}
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge tone={sub.isElective ? 'purple' : 'slate'}>{sub.isElective ? 'Elective' : 'Core'}</Badge>
                              </td>
                              <td className="px-4 py-2.5 text-right font-medium">{sub.credits} cr · {sub.maxMarks}m</td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openSubjectModal(sub)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  title="Delete unused subject"
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Subject',
                                      itemTitle: `${sub.code} — ${sub.name}`,
                                      onConfirm: async () => {
                                        await deleteSubjectApi(sub.id);
                                        await reloadAdminData();
                                        setToast(`Deleted subject ${sub.code}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeSubPage}
                      pageSize={subPageSize}
                      total={filteredSubjects.length}
                      itemLabel="subject(s)"
                      onPageChange={setSubPage}
                      onPageSizeChange={setSubPageSize}
                    />
                  </>
                )}
              </Card>
            )}

            {/* Academic Regulations + Semester Curriculum Structure */}
            {(currFocus === 'all' || currFocus === 'structure') && (
              <Card
                title="Curriculum Structure & Academic Regulations"
                subtitle="Configure Regulations and Sem 1–4 Regular · Sem 5–7 Electives · Sem 8 Project + Internship rules per programme."
                topAccent="cyan"
                action={
                  <button
                    type="button"
                    onClick={openCurriculumModal}
                    className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                  >
                    + Create Curriculum Structure
                  </button>
                }
              >
                <div className="space-y-4 text-xs">
                  {/* Integrated Regulations Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-700">Regulations:</span>
                      {regulations.length === 0 ? (
                        <span className="text-slate-500">None registered yet.</span>
                      ) : (
                        regulations.map((r) => (
                          <span key={r.code} className="inline-flex items-center gap-1">
                            <Badge tone="blue">{r.label}</Badge>
                            {r.source === 'settings' && (
                              <button
                                type="button"
                                title={`Remove unused regulation ${r.code}`}
                                onClick={() =>
                                  openDeleteConfirm({
                                    entityLabel: 'Regulation',
                                    itemTitle: r.code,
                                    onConfirm: async () => {
                                      await deleteRegulationApi(r.code);
                                      await refreshAuxiliaryLists();
                                      setToast(`Deleted regulation ${r.code}.`);
                                    },
                                  })
                                }
                                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-5 sm:w-5 h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ))
                      )}
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const clean = newRegulationCode.trim().toUpperCase();
                        if (!clean || clean.length < 2) {
                          setToast('Enter a valid regulation code (e.g., R26).');
                          return;
                        }
                        try {
                          await addRegulationApi(clean);
                          setNewRegulationCode('');
                          await refreshAuxiliaryLists();
                          setToast(`Added regulation ${clean}.`);
                        } catch (err) {
                          setToast(err instanceof Error ? err.message : 'Failed to add regulation.');
                        }
                      }}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input
                        value={newRegulationCode}
                        onChange={(e) => setNewRegulationCode(e.target.value)}
                        placeholder="New code (e.g. R27)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono uppercase w-full sm:w-36"
                      />
                      <button type="submit" className="rounded-lg border border-[#0061F2] bg-white px-3 py-1.5 font-semibold text-[#0052CC] hover:bg-blue-50">
                        + Add Regulation
                      </button>
                    </form>
                  </div>

                  {structures.length === 0 ? (
                    <div className="space-y-3 text-center pb-2">
                      <EmptyState
                        title="No curriculum structures created yet"
                        description="Create a curriculum structure (linking Course, Branch, Academic Year & Regulation) to automatically scaffold Semesters 1–8 and enable Sem 5–7 Elective Groups."
                      />
                      <button
                        type="button"
                        onClick={openCurriculumModal}
                        className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                      >
                        + Create First Curriculum Structure
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-700">Active Blueprint:</span>
                          <Select
                            value={activeStruct?.id ?? ''}
                            onChange={(e) => setSelectedCurrStructId(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-900"
                          >
                            {structures.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name} · {st.regulationName}
                              </option>
                            ))}
                          </Select>
                        </div>
                        {activeStruct && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                            <Badge tone="blue">{activeStruct.regulationName}</Badge>
                            <span>·</span>
                            <span>{state.courses.find((c) => c.id === activeStruct.courseId)?.code ?? 'Course'}</span>
                            {activeStruct.branchId && (
                              <>
                                <span>›</span>
                                <span className="font-semibold text-slate-800">
                                  {state.branches.find((b) => b.id === activeStruct.branchId)?.code ?? 'Branch'}
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span>{state.academicYears.find((a) => a.id === activeStruct.academicYearId)?.label ?? ''}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStruct(activeStruct);
                                setEditStructName(activeStruct.name);
                                setEditStructReg(activeStruct.regulationName);
                                setEditStructError(null);
                              }}
                              className="ml-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-50"
                            >
                              Edit Blueprint
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openDeleteConfirm({
                                  entityLabel: 'Curriculum Structure',
                                  itemTitle: `${activeStruct.name} (${activeStruct.regulationName})`,
                                  onConfirm: async () => {
                                    await deleteCurriculumStructureApi(activeStruct.id);
                                    await reloadAdminData();
                                    setToast(`Deleted curriculum structure ${activeStruct.name}.`);
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete Blueprint
                            </button>
                          </div>
                        )}
                      </div>

                      <TableWrap>
                        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">Year · Semester</th>
                            <th className="px-4 py-2.5">Phase / Structure Type</th>
                            <th className="px-4 py-2.5">Enabled Components</th>
                            <th className="px-4 py-2.5">Elective Limits</th>
                            <th className="px-4 py-2.5">Selection Window / Notes</th>
                            <th className="px-4 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {structSemesters.map((cs) => {
                            const mappedSubs = (state.curriculumSubjects ?? []).filter((m) => m.curriculumSemesterId === cs.id);
                            return (
                            <tr key={cs.id}>
                              <td className="px-4 py-2.5 font-semibold text-slate-900">
                                <Badge tone={cs.structureType === 'ELECTIVE' ? 'purple' : cs.structureType === 'FINAL_YEAR' ? 'green' : 'blue'}>
                                  {formatDerivedAcademicYear(cs.semesterNumber)}
                                </Badge>{' '}
                                <span className="ml-1">Semester {cs.semesterNumber}</span>
                                {mappedSubs.length > 0 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1 font-normal">
                                    {mappedSubs.map((ms) => {
                                      const subObj = state.subjects.find((s) => s.id === ms.subjectId);
                                      return (
                                        <span key={ms.id} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700">
                                          <span className="font-mono font-semibold text-[#0052CC]">{subObj?.code ?? ms.subjectId.slice(0, 6)}</span>
                                          <button
                                            type="button"
                                            title="Unmap subject from this curriculum semester"
                                            onClick={() =>
                                              openDeleteConfirm({
                                                entityLabel: 'Subject Mapping',
                                                itemTitle: `${subObj?.code ?? 'Subject'} from Semester ${cs.semesterNumber}`,
                                                onConfirm: async () => {
                                                  await unmapCurriculumSubjectApi(cs.id, ms.subjectId);
                                                  await reloadAdminData();
                                                  setToast(`Unmapped ${subObj?.code ?? 'subject'} from Semester ${cs.semesterNumber}.`);
                                                },
                                              })
                                            }
                                            className="text-slate-400 hover:text-rose-600"
                                          >
                                            <X className="h-2.5 w-2.5" />
                                          </button>
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                <Select
                                  value={cs.structureType}
                                  onChange={async (e) => {
                                    const nextType = e.target.value as 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
                                    try {
                                      await updateCurriculumSemesterApi(cs.id, {
                                        structureType: nextType,
                                        hasCoreSubjects: nextType !== 'FINAL_YEAR',
                                        hasElectives: nextType === 'ELECTIVE',
                                        hasMajorProject: nextType === 'FINAL_YEAR',
                                        hasInternship: nextType === 'FINAL_YEAR',
                                        minElectives: nextType === 'ELECTIVE' ? Math.max(1, cs.minElectives || 1) : 0,
                                        maxElectives: nextType === 'ELECTIVE' ? Math.max(1, cs.maxElectives || 2) : 0,
                                      });
                                      await reloadAdminData();
                                      setToast(`Semester ${cs.semesterNumber} structure updated to ${nextType}.`);
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Failed to update curriculum semester.');
                                    }
                                  }}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                                >
                                  <option value="REGULAR">Regular (Core Only)</option>
                                  <option value="ELECTIVE">Elective Semester (5–7)</option>
                                  <option value="FINAL_YEAR">Final Year (Project + Internship)</option>
                                </Select>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  {cs.hasCoreSubjects && <Badge tone="slate">Core</Badge>}
                                  {cs.hasElectives && <Badge tone="purple">Electives</Badge>}
                                  {cs.hasMajorProject && <Badge tone="blue">Major Project</Badge>}
                                  {cs.hasInternship && <Badge tone="green">Internship</Badge>}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-medium">
                                {cs.hasElectives ? `${cs.minElectives}–${cs.maxElectives} electives` : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-slate-600">
                                {cs.hasElectives
                                  ? `${cs.selectionStartDate ?? 'Open'} → ${cs.selectionEndDate ?? 'Open'} (Change: ${cs.changeDeadlineDate ?? 'TBA'})`
                                  : cs.notes ?? '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => openEditCurSemModal(cs)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit Rules
                                </button>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </TableWrap>
                    </>
                  )}
                </div>
              </Card>
            )}

            {/* Elective Groups & Options (Sem 5-7) */}
            {(currFocus === 'all' || currFocus === 'electives') && (
              <Card
                title="Semesters 5–7 Elective Groups & Seat Allocation"
                subtitle="Organize elective baskets, capacity limits, and faculty assignments; confirm student selections."
                topAccent="amber"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={electiveCurSemesters.length === 0}
                      onClick={() => {
                        setElecError(null);
                        setNewGrpCurSemId(electiveCurSemesters[0]?.id ?? '');
                        setNewGrpName('');
                        setNewGrpMin(1);
                        setNewGrpMax(2);
                        setNewGrpStart('');
                        setNewGrpEnd('');
                        setNewGrpDeadline('');
                        setElecGroupModalOpen(true);
                      }}
                      className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                    >
                      + Create Elective Group
                    </button>
                    <button
                      type="button"
                      disabled={(state.electiveGroups ?? []).length === 0 || electiveCount === 0}
                      onClick={() => {
                        setElecError(null);
                        setNewOptGroupId((state.electiveGroups ?? [])[0]?.id ?? '');
                        setNewOptSubId(state.subjects.find((s) => s.isElective)?.id ?? '');
                        setNewOptFacId(activeFacultyList[0]?.id ?? '');
                        setNewOptCap(40);
                        setElecOptModalOpen(true);
                      }}
                      className="rounded-lg border border-[#0061F2] bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#0052CC] hover:bg-blue-100 disabled:opacity-50"
                    >
                      + Map Option
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await confirmElectiveSelectionsApi();
                          await reloadAdminData();
                          setToast(`Confirmed ${res.confirmed} pending elective selection(s).`);
                        } catch (err) {
                          setToast(err instanceof Error ? err.message : 'Failed to confirm elective selections.');
                        }
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Confirm Pending ({pendingElecCount})
                    </button>
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  {(state.electiveGroups ?? []).length === 0 ? (
                    <EmptyState
                      title="No Sem 5–7 elective groups configured yet"
                      description={
                        electiveCurSemesters.length === 0
                          ? 'First create a Curriculum Structure with a branch (above) to unlock Elective Semesters 5–7.'
                          : 'Click "+ Create Elective Group" above to define an elective basket and map elective subjects.'
                      }
                    />
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {(state.electiveGroups ?? []).map((grp) => {
                        const opts = (state.electiveOptions ?? []).filter((o) => o.electiveGroupId === grp.id);
                        const sels = (state.studentElectiveSelections ?? []).filter((s) => s.electiveGroupId === grp.id && s.status !== 'Changed');
                        const sem = state.semesters.find((s) => s.id === grp.semesterId);
                        return (
                          <div key={grp.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="font-bold text-sm text-slate-900">{grp.name}</p>
                                  {sem && <Badge tone="purple">{sem.label}</Badge>}
                                </div>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Limit: {grp.minSelections}–{grp.maxSelections} selection(s) · {sels.length} student pick(s)
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const res = await confirmElectiveSelectionsApi(grp.id);
                                      await reloadAdminData();
                                      setToast(`Confirmed ${res.confirmed} selection(s) in group.`);
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Failed to confirm group selections.');
                                    }
                                  }}
                                  className="rounded-lg bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                                >
                                  Confirm Group
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setElecError(null);
                                    setEditingElecGroup(grp);
                                    setEditGrpName(grp.name);
                                    setEditGrpMin(grp.minSelections);
                                    setEditGrpMax(grp.maxSelections);
                                    setEditGrpStart(grp.selectionStartDate ?? '');
                                    setEditGrpEnd(grp.selectionEndDate ?? '');
                                    setEditGrpDeadline(grp.changeDeadlineDate ?? '');
                                  }}
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={sels.length > 0}
                                  title={sels.length > 0 ? `Cannot delete: ${sels.length} student selection(s) exist` : 'Delete unused elective group'}
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Elective Group',
                                      itemTitle: grp.name,
                                      onConfirm: async () => {
                                        await deleteElectiveGroupApi(grp.id);
                                        await reloadAdminData();
                                        setToast(`Deleted elective group ${grp.name}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <div className="space-y-1.5">
                              {opts.length === 0 ? (
                                <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-[11px] text-slate-500">
                                  No elective subjects mapped yet. Use &quot;+ Map Option&quot; above.
                                </p>
                              ) : (
                                opts.map((opt) => {
                                  const sub = state.subjects.find((s) => s.id === opt.subjectId);
                                  const fac = state.faculty.find((f) => f.id === opt.facultyId);
                                  const count = sels.filter((s) => s.electiveOptionId === opt.id).length;
                                  return (
                                    <div key={opt.id} className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2">
                                      <span className="truncate text-slate-800">
                                        <strong className="font-mono text-[#0052CC]">{sub?.code}</strong> {sub?.name}{' '}
                                        {fac && <span className="text-slate-500">· {fac.name}</span>}
                                      </span>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <Badge tone={opt.maxCapacity && count >= opt.maxCapacity ? 'red' : 'blue'}>
                                          {count}{opt.maxCapacity ? ` / ${opt.maxCapacity}` : ''} seats
                                        </Badge>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setElecError(null);
                                            setEditingElecOption(opt);
                                            setEditOptFacId(opt.facultyId ?? '');
                                            setEditOptCap(opt.maxCapacity ?? 40);
                                          }}
                                          className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          disabled={count > 0}
                                          title={count > 0 ? `Cannot remove: ${count} student selection(s) exist` : 'Remove elective option'}
                                          onClick={() =>
                                            openDeleteConfirm({
                                              entityLabel: 'Elective Option',
                                              itemTitle: `${sub?.code ?? ''} — ${sub?.name ?? ''}`,
                                              onConfirm: async () => {
                                                await deleteElectiveOptionApi(opt.id);
                                                await reloadAdminData();
                                                setToast(`Removed ${sub?.code ?? 'option'} from ${grp.name}.`);
                                              },
                                            })
                                          }
                                          className="inline-flex min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-5 sm:w-5 h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {pendingElectiveReqsCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs">
                      <span><strong>{pendingElectiveReqsCount}</strong> pending elective change request(s) awaiting review.</span>
                      <button type="button" onClick={onOpenRequestQueue} className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">Open Request Queue</button>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {/* Semester 8 Major Project & Internship Administration */}
            {(currFocus === 'all' || currFocus === 'capstone') && (
              <Card
                title="Semester 8 — Major Project & Internship Administration"
                subtitle="Filter final-year submissions, assign active project supervisors, and verify student internships."
                topAccent="green"
              >
                <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="search"
                    value={capSearch}
                    onChange={(e) => {
                      setCapSearch(e.target.value);
                      setProjPage(1);
                      setInternPage(1);
                    }}
                    placeholder="Search student roll no, project title, or organization..."
                    className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 py-2"
                  />
                  <Select
                    value={capStatusFilter}
                    onChange={(e) => {
                      setCapStatusFilter(e.target.value as 'all' | 'Submitted' | 'In Progress' | 'Approved' | 'Evaluated');
                      setProjPage(1);
                      setInternPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="all">All Statuses</option>
                    <option value="Submitted">Submitted</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Approved">Approved</option>
                    <option value="Evaluated">Evaluated</option>
                  </Select>
                  {(capSearch || capStatusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCapSearch('');
                        setCapStatusFilter('all');
                        setProjPage(1);
                        setInternPage(1);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between">
                      <p className="font-bold text-sm text-slate-900">Major Projects</p>
                      <Badge tone="blue">{filteredProjects.length}</Badge>
                    </div>
                    {filteredProjects.length === 0 ? (
                      <EmptyState title="No Semester 8 projects match" description="Student proposals submitted in Semester 8 appear here." />
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          {pagedProjects.map((proj) => {
                            const stu = state.students.find((s) => s.id === proj.studentId);
                            const activeSup = (state.projectSupervisors ?? []).find((ps) => ps.majorProjectId === proj.id && ps.isActive);
                            const supFac = state.faculty.find((f) => f.id === activeSup?.facultyId);
                            const chosenFac = projSupMap[proj.id] ?? activeSup?.facultyId ?? activeFacultyList[0]?.id ?? '';
                            return (
                              <div key={proj.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 shadow-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900">{proj.title}</span>
                                  <Badge>{proj.status}</Badge>
                                </div>
                                <p className="text-slate-600">
                                  <span className="font-mono font-semibold text-slate-800">{stu?.rollNumber}</span> — {stu?.name} · Supervisor:{' '}
                                  <strong className={supFac ? 'text-emerald-700' : 'text-amber-700'}>{supFac?.name ?? 'Unassigned'}</strong>
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  <Select value={chosenFac} onChange={(e) => setProjSupMap((p) => ({ ...p, [proj.id]: e.target.value }))} className="w-full sm:w-auto sm:flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                                    {activeFacultyList.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                                  </Select>
                                  <button
                                    type="button"
                                    disabled={!chosenFac}
                                    onClick={async () => {
                                      try {
                                        await assignProjectSupervisorAdminApi(proj.id, chosenFac);
                                        await reloadAdminData();
                                        setToast('Project supervisor assigned.');
                                      } catch (err) {
                                        setToast(err instanceof Error ? err.message : 'Failed to assign supervisor.');
                                      }
                                    }}
                                    className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                                  >
                                    {activeSup ? 'Reassign' : 'Assign Supervisor'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <PaginationBar
                          page={safeProjPage}
                          pageSize={projPageSize}
                          total={filteredProjects.length}
                          itemLabel="project(s)"
                          onPageChange={setProjPage}
                          onPageSizeChange={(n) => {
                            setProjPageSize(n);
                            setProjPage(1);
                          }}
                        />
                      </>
                    )}
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between">
                      <p className="font-bold text-sm text-slate-900">Internships</p>
                      <Badge tone="green">{filteredInternships.length}</Badge>
                    </div>
                    {filteredInternships.length === 0 ? (
                      <EmptyState title="No Semester 8 internships match" description="Submitted student internships appear here for verification." />
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          {pagedInternships.map((rec) => {
                            const stu = state.students.find((s) => s.id === rec.studentId);
                            const activeSup = (state.internshipSupervisors ?? []).find((isup) => isup.internshipRecordId === rec.id && isup.isActive);
                            const supFac = state.faculty.find((f) => f.id === activeSup?.facultyId);
                            const chosenFac = internSupMap[rec.id] ?? activeSup?.facultyId ?? activeFacultyList[0]?.id ?? '';
                            return (
                              <div key={rec.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 shadow-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900">{rec.organizationName} — {rec.roleTitle}</span>
                                  <Badge tone={rec.status === 'Approved' || rec.status === 'Evaluated' ? 'green' : 'amber'}>{rec.status}</Badge>
                                </div>
                                <p className="text-slate-600">
                                  <span className="font-mono font-semibold text-slate-800">{stu?.rollNumber}</span> ({stu?.name}) · {rec.durationWeeks} wks · Coordinator:{' '}
                                  <strong className={supFac ? 'text-emerald-700' : 'text-amber-700'}>{supFac?.name ?? 'Unassigned'}</strong>
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  <Select value={chosenFac} onChange={(e) => setInternSupMap((p) => ({ ...p, [rec.id]: e.target.value }))} className="w-full sm:w-auto sm:flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                                    {activeFacultyList.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                                  </Select>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await verifyInternshipAdminApi(rec.id, true, chosenFac || undefined);
                                        await reloadAdminData();
                                        setToast('Internship verified & coordinator assigned.');
                                      } catch (err) {
                                        setToast(err instanceof Error ? err.message : 'Failed to verify internship.');
                                      }
                                    }}
                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Verify &amp; Assign
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <PaginationBar
                          page={safeInternPage}
                          pageSize={internPageSize}
                          total={filteredInternships.length}
                          itemLabel="internship(s)"
                          onPageChange={setInternPage}
                          onPageSizeChange={(n) => {
                            setInternPageSize(n);
                            setInternPage(1);
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>
              </Card>
            )}
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* SUB-TAB 4: EXAM ROOMS & CENTRES                                   */}
      {/* ================================================================= */}
      {subTab === 'rooms' && (() => {
        const cq = centreSearch.trim().toLowerCase();
        const filteredCentres = examCentres.filter((c) => {
          if (!cq) return true;
          return (
            c.code.toLowerCase().includes(cq) ||
            c.name.toLowerCase().includes(cq) ||
            c.address.toLowerCase().includes(cq)
          );
        });
        const safeCentrePage = Math.min(centrePage, Math.max(1, Math.ceil(filteredCentres.length / centrePageSize)));
        const pagedCentres = filteredCentres.slice((safeCentrePage - 1) * centrePageSize, safeCentrePage * centrePageSize);

        const rq = roomSearch.trim().toLowerCase();
        const filteredRooms = state.examRooms.filter((r) => {
          if (roomCentreFilter === '__unassigned__' && r.centreId) return false;
          if (roomCentreFilter && roomCentreFilter !== '__unassigned__' && r.centreId !== roomCentreFilter) return false;
          if (roomStatusFilter !== 'all' && r.status !== roomStatusFilter) return false;
          if (
            rq &&
            !r.roomNumber.toLowerCase().includes(rq) &&
            !r.building.toLowerCase().includes(rq) &&
            !(r.centreCode?.toLowerCase().includes(rq) ?? false)
          ) {
            return false;
          }
          return true;
        });
        const safeRoomPage = Math.min(roomPage, Math.max(1, Math.ceil(filteredRooms.length / roomPageSize)));
        const pagedRooms = filteredRooms.slice((safeRoomPage - 1) * roomPageSize, safeRoomPage * roomPageSize);

        return (
          <div className="space-y-6">
            <Card
              title="Examination Centres"
              topAccent="blue"
              subtitle="Authorized campuses & exam centres linked to examination halls."
              action={
                <button
                  type="button"
                  onClick={() => openCentreModal()}
                  className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                >
                  + Add Exam Centre
                </button>
              }
            >
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={centreSearch}
                    onChange={(e) => {
                      setCentreSearch(e.target.value);
                      setCentrePage(1);
                    }}
                    placeholder="Search centre code, name, or address..."
                    className="flex-1 min-w-[200px] sm:max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                  {centreSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setCentreSearch('');
                        setCentrePage(1);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {filteredCentres.length === 0 ? (
                  <EmptyState
                    title="No matching exam centres"
                    description="Click + Add Exam Centre above or clear your search filter."
                  />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Code</th>
                          <th className="px-4 py-2.5">Centre Name</th>
                          <th className="px-4 py-2.5">Campus / Address</th>
                          <th className="px-4 py-2.5 text-right">Rooms</th>
                          <th className="px-4 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedCentres.map((c) => {
                          const linkedRooms = state.examRooms.filter((r) => r.centreId === c.id).length;
                          const roomLinks = Math.max(linkedRooms, c.rooms?.length ?? 0);
                          return (
                            <tr key={c.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#0052CC]">{c.code}</td>
                              <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                              <td className="px-4 py-2.5 text-slate-600">{c.address}</td>
                              <td className="px-4 py-2.5 text-right">
                                <Badge tone="slate">{roomLinks}</Badge>
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openCentreModal(c)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={roomLinks > 0}
                                  title={roomLinks > 0 ? `Cannot delete: ${roomLinks} exam room(s) linked` : 'Delete unused exam centre'}
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Exam Centre',
                                      itemTitle: `${c.code} — ${c.name}`,
                                      onConfirm: async () => {
                                        await deleteExamCentreApi(c.id);
                                        await refreshAuxiliaryLists();
                                        setToast(`Deleted exam centre ${c.code}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeCentrePage}
                      pageSize={centrePageSize}
                      total={filteredCentres.length}
                      itemLabel="centre(s)"
                      onPageChange={setCentrePage}
                      onPageSizeChange={setCentrePageSize}
                    />
                  </>
                )}
              </div>
            </Card>

            <Card
              title="Institutional Examination Rooms"
              topAccent="amber"
              subtitle="Manage exam centres, room geometry (Rows × Columns), usable seat capacity, and availability."
              action={
                <button
                  type="button"
                  onClick={() => openRoomModal()}
                  className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] shrink-0"
                >
                  + Add Exam Room
                </button>
              }
            >
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(240px,1.5fr)_minmax(180px,1fr)_minmax(150px,0.8fr)_auto] gap-2">
                  <input
                    id="room-search"
                    name="roomSearch"
                    aria-label="Search rooms by number, building, or centre"
                    type="search"
                    value={roomSearch}
                    onChange={(e) => {
                      setRoomSearch(e.target.value);
                      setRoomPage(1);
                    }}
                    placeholder="Search room, building, or centre..."
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                  />
                  <Select
                    id="room-centre-filter"
                    aria-label="Filter rooms by exam centre"
                    value={roomCentreFilter}
                    onChange={(e) => {
                      setRoomCentreFilter(e.target.value);
                      setRoomPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="">All Exam Centres</option>
                    {examCentres.map((c) => (
                      <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                    ))}
                    <option value="__unassigned__">Unassigned to Centre</option>
                  </Select>
                  <Select
                    id="room-status-filter"
                    aria-label="Filter rooms by status"
                    value={roomStatusFilter}
                    onChange={(e) => {
                      setRoomStatusFilter(e.target.value as 'all' | 'Available' | 'Maintenance');
                      setRoomPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="all">All Status</option>
                    <option value="Available">Available Only</option>
                    <option value="Maintenance">Maintenance Only</option>
                  </Select>
                  {(roomSearch || roomCentreFilter || roomStatusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoomSearch('');
                        setRoomCentreFilter('');
                        setRoomStatusFilter('all');
                        setRoomPage(1);
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>

                {filteredRooms.length === 0 ? (
                  <EmptyState title="No matching examination rooms" description="Adjust filters or click + Add Exam Room above." />
                ) : (
                  <>
                    <TableWrap>
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Room</th>
                          <th className="px-4 py-2.5">Exam Centre</th>
                          <th className="px-4 py-2.5">Building · Floor</th>
                          <th className="px-4 py-2.5">Grid Layout</th>
                          <th className="px-4 py-2.5 text-right">Usable Capacity</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {pagedRooms.map((r) => {
                          const linkedCentre = examCentres.find((c) => c.id === r.centreId);
                          const centreCodeLabel = r.centreCode ?? linkedCentre?.code;
                          return (
                            <tr key={r.id}>
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                  <span className="font-mono font-semibold text-[#0052CC] whitespace-nowrap">{r.roomNumber}</span>
                                  {r.accessible && (
                                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0052CC] whitespace-nowrap">
                                      Accessible
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                {centreCodeLabel ? (
                                  <Badge tone="blue">{centreCodeLabel}</Badge>
                                ) : (
                                  <span className="text-slate-400">Unassigned</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-slate-700">{r.building} · {r.floor ?? 'Floor 1'}</td>
                              <td className="px-4 py-2.5 font-mono text-slate-600">{r.rowsCount ?? 5} rows × {r.columnsCount ?? 6} cols</td>
                              <td className="px-4 py-2.5 text-right font-semibold">{r.capacity} seats</td>
                              <td className="px-4 py-2.5"><Badge tone={r.status === 'Available' ? 'green' : 'red'}>{r.status}</Badge></td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => openRoomModal(r)}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await updateExamRoomApi(r.id, {
                                        status: r.status === 'Available' ? 'Maintenance' : 'Available',
                                      });
                                      await reloadAdminData();
                                      setToast(`Updated ${r.roomNumber} status.`);
                                    } catch (err) {
                                      setToast(err instanceof Error ? err.message : 'Failed to update exam room.');
                                    }
                                  }}
                                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Set {r.status === 'Available' ? 'Maintenance' : 'Available'}
                                </button>
                                <button
                                  type="button"
                                  title="Delete unused exam room"
                                  onClick={() =>
                                    openDeleteConfirm({
                                      entityLabel: 'Exam Room',
                                      itemTitle: `${r.roomNumber} (${r.building})`,
                                      onConfirm: async () => {
                                        await deleteExamRoomApi(r.id);
                                        await Promise.all([refreshAuxiliaryLists(), reloadAdminData()]);
                                        setToast(`Deleted room ${r.roomNumber}.`);
                                      },
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </TableWrap>
                    <PaginationBar
                      page={safeRoomPage}
                      pageSize={roomPageSize}
                      total={filteredRooms.length}
                      itemLabel="room(s)"
                      onPageChange={setRoomPage}
                      onPageSizeChange={setRoomPageSize}
                    />
                  </>
                )}
              </div>
            </Card>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* MODALS: DEPARTMENTS, ACADEMIC YEARS, SEMESTERS, COURSES, BRANCHES, */}
      {/* SECTIONS, SUBJECTS                                                */}
      {/* ================================================================= */}

      {/* Add Department Modal */}
      <Modal open={addDeptOpen} onClose={() => { if (!deptSubmitting) { setAddDeptOpen(false); setDeptFormErrors({}); } }} title="Add Department" maxWidth="max-w-md">
        <form noValidate onSubmit={handleCreateDepartment} className="space-y-4 text-xs">
          {deptFormErrors.form && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{deptFormErrors.form}</span>
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor="acad-add-dept-code" className="block font-semibold text-slate-600">Department Code <span className="text-red-500">*</span></label>
            <input id="acad-add-dept-code" value={newDeptCode} onChange={(e) => { setNewDeptCode(e.target.value); clearDeptError(setDeptFormErrors, 'code'); }} placeholder="e.g. MECH, CSE" className={`w-full rounded-lg border px-3 py-2 font-mono uppercase ${deptFormErrors.code ? 'border-red-400 bg-red-50/40' : 'border-slate-300'}`} />
            {deptFormErrors.code && <p className="text-[11px] font-medium text-red-600">{deptFormErrors.code}</p>}
          </div>
          <div className="space-y-1">
            <label htmlFor="acad-add-dept-name" className="block font-semibold text-slate-600">Department Name <span className="text-red-500">*</span></label>
            <input id="acad-add-dept-name" value={newDeptName} onChange={(e) => { setNewDeptName(e.target.value); clearDeptError(setDeptFormErrors, 'name'); }} placeholder="e.g. Mechanical Engineering" className={`w-full rounded-lg border px-3 py-2 ${deptFormErrors.name ? 'border-red-400 bg-red-50/40' : 'border-slate-300'}`} />
            {deptFormErrors.name && <p className="text-[11px] font-medium text-red-600">{deptFormErrors.name}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" disabled={deptSubmitting} onClick={() => setAddDeptOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={deptSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">{deptSubmitting ? 'Creating...' : 'Create Department'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Department Modal */}
      <Modal open={!!editingDept} onClose={() => { if (!editDeptSubmitting) { setEditingDept(null); setEditDeptStatusConfirm(false); } }} title={editingDept ? `Edit Department — ${editingDept.code}` : 'Edit Department'} maxWidth="max-w-lg">
        {editingDept && (() => {
          const deptActiveFaculty = state.faculty.filter((f) => f.departmentId === editingDept.id && f.status === 'Active');
          const activeStuCount = state.students.filter((s) => s.departmentId === editingDept.id && s.status === 'Active').length;
          const deptBranches = state.branches.filter((b) => b.departmentId === editingDept.id);
          const hasActiveBlockers = deptActiveFaculty.length > 0 || activeStuCount > 0;
          const cannotDeactivate = editDeptStatus === 'Inactive' && editingDept.status === 'Active' && hasActiveBlockers;
          return (
            <form noValidate onSubmit={handleUpdateDepartment} className="space-y-4 text-xs">
              {editDeptErrors.form && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{editDeptErrors.form}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-600">Department Code <span className="text-red-500">*</span></label>
                  <input value={editDeptCode} onChange={(e) => { setEditDeptCode(e.target.value); clearDeptError(setEditDeptErrors, 'code'); }} className={`w-full rounded-lg border px-3 py-2 font-mono uppercase ${editDeptErrors.code ? 'border-red-400 bg-red-50/40' : 'border-slate-300'}`} />
                  {editDeptErrors.code && <p className="text-[11px] font-medium text-red-600">{editDeptErrors.code}</p>}
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-600">Status</label>
                  <Select value={editDeptStatus} onChange={(e) => { setEditDeptStatus(e.target.value as 'Active' | 'Inactive'); setEditDeptStatusConfirm(false); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Department Name <span className="text-red-500">*</span></label>
                <input value={editDeptName} onChange={(e) => { setEditDeptName(e.target.value); clearDeptError(setEditDeptErrors, 'name'); }} className={`w-full rounded-lg border px-3 py-2 ${editDeptErrors.name ? 'border-red-400 bg-red-50/40' : 'border-slate-300'}`} />
                {editDeptErrors.name && <p className="text-[11px] font-medium text-red-600">{editDeptErrors.name}</p>}
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Head of Department (HOD)</label>
                <Select value={editDeptHodId} onChange={(e) => setEditDeptHodId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value="">Unassigned</option>
                  {deptActiveFaculty.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.facultyCode} · {f.designation})</option>)}
                </Select>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Linked active records: <strong>{activeStuCount}</strong> student(s) · <strong>{deptActiveFaculty.length}</strong> faculty · <strong>{deptBranches.length}</strong> branch(es)
              </div>
              {cannotDeactivate && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                  Cannot deactivate while active students or faculty are assigned.
                </div>
              )}
              {!cannotDeactivate && editDeptStatusConfirm && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 font-medium">
                  Confirm deactivating &quot;{editDeptCode.trim().toUpperCase()}&quot;? Inactive departments cannot receive new courses, branches, faculty, or students.
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" disabled={editDeptSubmitting} onClick={() => setEditingDept(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
                <button type="submit" disabled={editDeptSubmitting || cannotDeactivate} className={`rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50 ${editDeptStatusConfirm ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#0061F2] hover:bg-[#0052CC]'}`}>
                  {editDeptSubmitting ? 'Saving...' : editDeptStatusConfirm ? 'Confirm & Save' : 'Save Changes'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Add / Configure Academic Year Modal */}
      <Modal
        open={ayModalOpen}
        onClose={() => { if (!aySubmitting) { setAyModalOpen(false); setEditingAyId(null); } }}
        title={editingAyId ? `Configure Academic Year (${ayLabel})` : 'Create Academic Year & Calendar Template'}
        maxWidth="max-w-2xl"
      >
        <form noValidate onSubmit={handleSaveAcademicYear} className="space-y-4 text-xs">
          {ayErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{ayErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Year Range Label <span className="text-red-500">*</span></label>
              <input value={ayLabel} onChange={(e) => { setAyLabel(e.target.value); setAyErrors({}); }} placeholder="e.g. 2027-2028" className={`w-full rounded-lg border px-3 py-2 font-mono ${ayErrors.label ? 'border-red-400 bg-red-50/40' : 'border-slate-300'}`} />
              {ayErrors.label && <p className="text-[11px] font-medium text-red-600">{ayErrors.label}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Start Date <span className="text-red-500">*</span></label>
              <input type="date" value={ayStartDate} onChange={(e) => { setAyStartDate(e.target.value); setAyErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">End Date <span className="text-red-500">*</span></label>
              <input type="date" value={ayEndDate} onChange={(e) => { setAyEndDate(e.target.value); setAyErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          {ayErrors.dates && <p className="text-[11px] font-medium text-red-600">{ayErrors.dates}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <p className="font-semibold text-slate-600 mb-1.5">Applicable Departments</p>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto rounded-lg border border-slate-200 p-2 bg-slate-50">
                {activeDepts.map((d) => {
                  const checked = ayDepartmentIds.includes(d.id);
                  return (
                    <label key={d.id} className={`inline-flex items-center gap-1 rounded px-2 py-1 border cursor-pointer ${checked ? 'border-blue-400 bg-blue-50 text-blue-900 font-semibold' : 'border-slate-200 bg-white text-slate-600'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAyDepartmentIds((prev) =>
                            checked ? prev.filter((x) => x !== d.id) : [...prev, d.id],
                          )
                        }
                      />
                      <span>{d.code}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-600 mb-1.5">Applicable Courses / Programs</p>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto rounded-lg border border-slate-200 p-2 bg-slate-50">
                {state.courses.map((c) => {
                  const checked = ayCourseIds.includes(c.id);
                  return (
                    <label key={c.id} className={`inline-flex items-center gap-1 rounded px-2 py-1 border cursor-pointer ${checked ? 'border-blue-400 bg-blue-50 text-blue-900 font-semibold' : 'border-slate-200 bg-white text-slate-600'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAyCourseIds((prev) =>
                            checked ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                          )
                        }
                      />
                      <span>{c.code}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <p className="font-semibold text-slate-600 mb-1.5">Applicable Regulations</p>
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-2 bg-slate-50">
                {regulations.map((r) => {
                  const checked = ayRegulations.includes(r.code);
                  return (
                    <label key={r.code} className={`inline-flex items-center gap-1 rounded px-2 py-1 border cursor-pointer ${checked ? 'border-emerald-400 bg-emerald-50 text-emerald-900 font-semibold' : 'border-slate-200 bg-white text-slate-600'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAyRegulations((prev) =>
                            checked ? prev.filter((x) => x !== r.code) : [...prev, r.code],
                          )
                        }
                      />
                      <span>{r.code}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-600 mb-1.5">Semester Mapping (Odd: 1,3,5,7 · Even: 2,4,6,8) <span className="text-red-500">*</span></p>
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-2 bg-slate-50">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((num) => {
                  const checked = aySemesters.includes(num);
                  return (
                    <label key={num} className={`inline-flex items-center gap-1 rounded px-2 py-1 border cursor-pointer ${checked ? 'border-blue-400 bg-blue-50 text-blue-900 font-semibold' : 'border-slate-200 bg-white text-slate-600'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAySemesters((prev) =>
                            checked ? prev.filter((x) => x !== num) : [...prev, num].sort((a, b) => a - b),
                          )
                        }
                      />
                      <span>Sem {num} ({num % 2 === 1 ? 'Odd' : 'Even'})</span>
                    </label>
                  );
                })}
              </div>
              {ayErrors.semesters && <p className="mt-1 text-[11px] font-medium text-red-600">{ayErrors.semesters}</p>}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-700">Academic Calendar Template (Optional Default Durations in Days)</p>
              <input
                value={ayTemplateName}
                onChange={(e) => setAyTemplateName(e.target.value)}
                placeholder="Template name"
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Mid-1 Days</label>
                <input type="number" min={1} value={ayMid1Days} onChange={(e) => setAyMid1Days(e.target.value)} placeholder="e.g. 6" className="w-full rounded border border-slate-300 bg-white px-2 py-1.5" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Mid-2 Days</label>
                <input type="number" min={1} value={ayMid2Days} onChange={(e) => setAyMid2Days(e.target.value)} placeholder="e.g. 6" className="w-full rounded border border-slate-300 bg-white px-2 py-1.5" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Practical Days</label>
                <input type="number" min={1} value={ayPracticalDays} onChange={(e) => setAyPracticalDays(e.target.value)} placeholder="e.g. 6" className="w-full rounded border border-slate-300 bg-white px-2 py-1.5" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Semester Exam Days</label>
                <input type="number" min={1} value={aySemExamDays} onChange={(e) => setAySemExamDays(e.target.value)} placeholder="e.g. 14" className="w-full rounded border border-slate-300 bg-white px-2 py-1.5" />
              </div>
            </div>
            {ayErrors.template && <p className="text-[11px] font-medium text-red-600">{ayErrors.template}</p>}
          </div>

          <label className="flex items-center gap-2 font-medium text-slate-700">
            <input type="checkbox" checked={ayCurrent} onChange={(e) => setAyCurrent(e.target.checked)} />
            Set as Current active Academic Year
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => { setAyModalOpen(false); setEditingAyId(null); }} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={aySubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">
              {aySubmitting ? 'Saving...' : editingAyId ? 'Save Academic Year Config' : 'Create Academic Year'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Semester Modal */}
      <Modal
        open={semModalOpen}
        onClose={() => { if (!semSubmitting) setSemModalOpen(false); }}
        title={editingSemester ? `Rename Semester S${editingSemester.number}` : 'Add Semester'}
        maxWidth="max-w-md"
      >
        <form noValidate onSubmit={handleSaveSemester} className="space-y-4 text-xs">
          {semErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{semErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Semester Number (1–12)</label>
              <input
                type="number"
                min={1}
                max={12}
                disabled={Boolean(editingSemester)}
                value={semNum}
                onChange={(e) => { const n = Number(e.target.value); setSemNum(n); setSemLabel(`Semester ${n}`); setSemErrors({}); }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100 disabled:text-slate-500"
              />
              {semErrors.number && <p className="text-[11px] text-red-600">{semErrors.number}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Derived Study Year</label>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-[#0052CC]">{formatDerivedAcademicYear(semNum)}</div>
            </div>
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Display Label <span className="text-red-500">*</span></label>
            <input value={semLabel} onChange={(e) => { setSemLabel(e.target.value); setSemErrors({}); }} placeholder="e.g. Semester 9" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            {semErrors.label && <p className="text-[11px] text-red-600">{semErrors.label}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setSemModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={semSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">
              {semSubmitting ? 'Saving...' : editingSemester ? 'Save Label' : 'Create Semester'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Course Modal */}
      <Modal open={courseModalOpen} onClose={() => { if (!courseSubmitting) setCourseModalOpen(false); }} title={editingCourse ? `Edit Course — ${editingCourse.code}` : 'Add Course'} maxWidth="max-w-md">
        <form noValidate onSubmit={handleSaveCourse} className="space-y-4 text-xs">
          {courseErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{courseErrors.form}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Course Code <span className="text-red-500">*</span></label>
            <input value={courseCode} onChange={(e) => { setCourseCode(e.target.value); setCourseErrors({}); }} placeholder="e.g. BTECH, MTECH, MBA" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
            {courseErrors.code && <p className="text-[11px] text-red-600">{courseErrors.code}</p>}
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Course Name <span className="text-red-500">*</span></label>
            <input value={courseName} onChange={(e) => { setCourseName(e.target.value); setCourseErrors({}); }} placeholder="e.g. Bachelor of Technology" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            {courseErrors.name && <p className="text-[11px] text-red-600">{courseErrors.name}</p>}
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Host Department <span className="text-red-500">*</span></label>
            <Select value={courseDeptId} onChange={(e) => { setCourseDeptId(e.target.value); setCourseErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">Select active department...</option>
              {activeDepts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
            </Select>
            {courseErrors.departmentId && <p className="text-[11px] text-red-600">{courseErrors.departmentId}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setCourseModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={courseSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{courseSubmitting ? 'Saving...' : 'Save Course'}</button>
          </div>
        </form>
      </Modal>

      {/* Branch Modal */}
      <Modal open={branchModalOpen} onClose={() => { if (!branchSubmitting) setBranchModalOpen(false); }} title={editingBranch ? `Edit Branch — ${editingBranch.code}` : 'Add Branch'} maxWidth="max-w-md">
        <form noValidate onSubmit={handleSaveBranch} className="space-y-4 text-xs">
          {branchErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{branchErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Course <span className="text-red-500">*</span></label>
              <Select value={branchCourseId} onChange={(e) => { setBranchCourseId(e.target.value); setBranchErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select course...</option>
                {state.courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
              </Select>
              {branchErrors.courseId && <p className="text-[11px] text-red-600">{branchErrors.courseId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Department <span className="text-red-500">*</span></label>
              <Select value={branchDeptId} onChange={(e) => { setBranchDeptId(e.target.value); setBranchErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select department...</option>
                {activeDepts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
              </Select>
              {branchErrors.departmentId && <p className="text-[11px] text-red-600">{branchErrors.departmentId}</p>}
            </div>
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Branch Code <span className="text-red-500">*</span></label>
            <input value={branchCode} onChange={(e) => { setBranchCode(e.target.value); setBranchErrors({}); }} placeholder="e.g. CSM, CSE, ECE" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
            {branchErrors.code && <p className="text-[11px] text-red-600">{branchErrors.code}</p>}
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Branch Name <span className="text-red-500">*</span></label>
            <input value={branchName} onChange={(e) => { setBranchName(e.target.value); setBranchErrors({}); }} placeholder="e.g. Computer Science (AI & ML)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            {branchErrors.name && <p className="text-[11px] text-red-600">{branchErrors.name}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setBranchModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={branchSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{branchSubmitting ? 'Saving...' : 'Save Branch'}</button>
          </div>
        </form>
      </Modal>

      {/* Section / Batch Quick Create & Rename Modal */}
      <Modal open={secModalOpen} onClose={() => { if (!secSubmitting) setSecModalOpen(false); }} title={editingBatchId ? 'Rename / Edit Section' : 'Quick Create Sections / Batches'} maxWidth="max-w-lg">
        <form noValidate onSubmit={handleSaveSections} className="space-y-4 text-xs">
          {secErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{secErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Academic Year <span className="text-red-500">*</span></label>
              <Select value={secAyId} onChange={(e) => { setSecAyId(e.target.value); setSecErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">Select year...</option>
                {state.academicYears.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </Select>
              {secErrors.academicYearId && <p className="text-[11px] text-red-600">{secErrors.academicYearId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Branch <span className="text-red-500">*</span></label>
              <Select value={secBranchId} onChange={(e) => { setSecBranchId(e.target.value); setSecErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">Select branch...</option>
                {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
              </Select>
              {secErrors.branchId && <p className="text-[11px] text-red-600">{secErrors.branchId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Year &amp; Semester <span className="text-red-500">*</span></label>
              <Select value={secSemId} onChange={(e) => { setSecSemId(e.target.value); setSecErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">Select semester...</option>
                {state.semesters.map((s) => (
                  <option key={s.id} value={s.id}>{formatDerivedAcademicYear(s.number)} · {s.label}</option>
                ))}
              </Select>
              {secErrors.semesterId && <p className="text-[11px] text-red-600">{secErrors.semesterId}</p>}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block font-semibold text-slate-600">
                {editingBatchId ? 'Section / Batch Name' : 'Section / Batch Names (comma-separated for multiple)'} <span className="text-red-500">*</span>
              </label>
              {!editingBatchId && (
                <button
                  type="button"
                  onClick={() => {
                    const brCode = state.branches.find((b) => b.id === secBranchId)?.code ?? 'SEC';
                    const semNum = state.semesters.find((s) => s.id === secSemId)?.number ?? 1;
                    setSecNamesInput(`${brCode}-S${semNum}-A, ${brCode}-S${semNum}-B, ${brCode}-S${semNum}-C`);
                    setSecErrors({});
                  }}
                  className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#0052CC] hover:bg-blue-100"
                >
                  Preset: A, B, C
                </button>
              )}
            </div>
            <input
              value={secNamesInput}
              onChange={(e) => { setSecNamesInput(e.target.value); setSecErrors({}); }}
              placeholder={editingBatchId ? 'e.g. CSE-S1-A' : 'e.g. CSE-S1-A, CSE-S1-B, CSE-S1-C'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {secErrors.name && <p className="text-[11px] text-red-600">{secErrors.name}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setSecModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={secSubmitting} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              {secSubmitting ? 'Saving...' : editingBatchId ? 'Save Section' : 'Create Section(s)'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Subject Add/Edit Modal */}
      <Modal open={subModalOpen} onClose={() => { if (!subSubmitting) setSubModalOpen(false); }} title={editingSubject ? `Edit Subject — ${editingSubject.code}` : 'Add Subject or Elective'} maxWidth="max-w-lg">
        <form noValidate onSubmit={handleSaveSubject} className="space-y-4 text-xs">
          {subErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{subErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Subject Code <span className="text-red-500">*</span></label>
              <input value={subCode} onChange={(e) => { setSubCode(e.target.value); setSubErrors({}); }} placeholder="e.g. CS507E" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
              {subErrors.code && <p className="text-[11px] text-red-600">{subErrors.code}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Subject Name <span className="text-red-500">*</span></label>
              <input value={subName} onChange={(e) => { setSubName(e.target.value); setSubErrors({}); }} placeholder="e.g. Cloud Architecture" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              {subErrors.name && <p className="text-[11px] text-red-600">{subErrors.name}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Branch <span className="text-red-500">*</span></label>
              <Select value={subBranchId} onChange={(e) => { setSubBranchId(e.target.value); setSubErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select branch...</option>
                {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
              </Select>
              {subErrors.branchId && <p className="text-[11px] text-red-600">{subErrors.branchId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Year · Semester <span className="text-red-500">*</span></label>
              <Select value={subSemId} onChange={(e) => { setSubSemId(e.target.value); setSubErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select semester...</option>
                {state.semesters.map((s) => (
                  <option key={s.id} value={s.id}>{formatDerivedAcademicYear(s.number)} · {s.label}</option>
                ))}
              </Select>
              {subErrors.semesterId && <p className="text-[11px] text-red-600">{subErrors.semesterId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Credits (1–10)</label>
              <input type="number" min={1} max={10} value={subCredits} onChange={(e) => setSubCredits(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              {subErrors.credits && <p className="text-[11px] text-red-600">{subErrors.credits}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Max Marks (10–500)</label>
              <input type="number" min={10} max={500} value={subMaxMarks} onChange={(e) => setSubMaxMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              {subErrors.maxMarks && <p className="text-[11px] text-red-600">{subErrors.maxMarks}</p>}
            </div>
          </div>
          <label className="flex items-center gap-2 font-medium text-slate-700">
            <input type="checkbox" checked={subElective} onChange={(e) => { setSubElective(e.target.checked); setSubErrors({}); }} />
            Elective Subject (only permitted in Elective Semesters 5–7)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setSubModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={subSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{subSubmitting ? 'Saving...' : 'Save Subject'}</button>
          </div>
        </form>
      </Modal>

      {/* Create Curriculum Structure Modal */}
      <Modal open={currModalOpen} onClose={() => { if (!currSubmitting) setCurrModalOpen(false); }} title="Create Curriculum Structure" maxWidth="max-w-lg">
        <form noValidate onSubmit={handleSaveCurriculumStructure} className="space-y-4 text-xs">
          {currErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{currErrors.form}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Academic Year <span className="text-red-500">*</span></label>
              <Select value={currAyId} onChange={(e) => { setCurrAyId(e.target.value); setCurrErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select year...</option>
                {state.academicYears.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
              </Select>
              {currErrors.academicYearId && <p className="text-[11px] text-red-600">{currErrors.academicYearId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Regulation Code <span className="text-red-500">*</span></label>
              <input value={currReg} onChange={(e) => { setCurrReg(e.target.value); setCurrErrors({}); }} placeholder="e.g. R26" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
              {currErrors.regulationName && <p className="text-[11px] text-red-600">{currErrors.regulationName}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Course <span className="text-red-500">*</span></label>
              <Select
                value={currCourseId}
                onChange={(e) => {
                  const nextCourseId = e.target.value;
                  setCurrCourseId(nextCourseId);
                  const matchingBr = state.branches.find((b) => b.courseId === nextCourseId);
                  if (matchingBr) setCurrBranchId(matchingBr.id);
                  setCurrErrors({});
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">Select course...</option>
                {state.courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
              </Select>
              {currErrors.courseId && <p className="text-[11px] text-red-600">{currErrors.courseId}</p>}
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Branch <span className="text-red-500">*</span></label>
              <Select value={currBranchId} onChange={(e) => { setCurrBranchId(e.target.value); setCurrErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Select branch...</option>
                {state.branches.filter((b) => !currCourseId || b.courseId === currCourseId).map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
              </Select>
              {currErrors.branchId && <p className="text-[11px] text-red-600">{currErrors.branchId}</p>}
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="block font-semibold text-slate-600">Structure Name <span className="text-red-500">*</span></label>
              <input value={currName} onChange={(e) => { setCurrName(e.target.value); setCurrErrors({}); }} placeholder="e.g. B.Tech CSE Curriculum (R26)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              {currErrors.name && <p className="text-[11px] text-red-600">{currErrors.name}</p>}
            </div>
          </div>
          <p className="text-[11px] text-slate-500">Automatically scaffolds Semesters 1–4 as Regular, Semesters 5–7 as Elective, and Semester 8 as Project + Internship.</p>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setCurrModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={currSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{currSubmitting ? 'Creating...' : 'Create Structure'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Curriculum Semester Rule Modal */}
      <Modal open={Boolean(editCurSem)} onClose={() => { if (!csSubmitting) setEditCurSem(null); }} title={editCurSem ? `Edit Semester ${editCurSem.semesterNumber} Rules` : 'Edit Semester Rules'} maxWidth="max-w-lg">
        <form noValidate onSubmit={handleSaveCurSemRule} className="space-y-4 text-xs">
          {csErrors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{csErrors.form}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Structure Type</label>
            <Select value={csType} onChange={(e) => { setCsType(e.target.value as 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR'); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="REGULAR">Regular (Core Only)</option>
              <option value="ELECTIVE">Elective Semester (5–7)</option>
              <option value="FINAL_YEAR">Final Year (Project + Internship)</option>
            </Select>
          </div>
          {csType === 'ELECTIVE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Min Electives</label>
                <input type="number" min={1} max={8} value={csMin} onChange={(e) => { setCsMin(Number(e.target.value)); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                {csErrors.minElectives && <p className="text-[11px] text-red-600">{csErrors.minElectives}</p>}
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Max Electives</label>
                <input type="number" min={1} max={10} value={csMax} onChange={(e) => { setCsMax(Number(e.target.value)); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                {csErrors.maxElectives && <p className="text-[11px] text-red-600">{csErrors.maxElectives}</p>}
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Selection Start Date</label>
                <input type="date" value={csStart} onChange={(e) => { setCsStart(e.target.value); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Selection End Date</label>
                <input type="date" value={csEnd} onChange={(e) => { setCsEnd(e.target.value); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="block font-semibold text-slate-600">Change Request Deadline</label>
                <input type="date" value={csDeadline} onChange={(e) => { setCsDeadline(e.target.value); setCsErrors({}); }} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                {csErrors.dates && <p className="text-[11px] text-red-600">{csErrors.dates}</p>}
              </div>
            </div>
          )}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Notes (Optional)</label>
            <input value={csNotes} onChange={(e) => setCsNotes(e.target.value)} placeholder="e.g. Standard foundation semester" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setEditCurSem(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={csSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{csSubmitting ? 'Saving...' : 'Save Rules'}</button>
          </div>
        </form>
      </Modal>

      {/* Create Elective Group Modal */}
      <Modal open={elecGroupModalOpen} onClose={() => { if (!elecSubmitting) setElecGroupModalOpen(false); }} title="Create Elective Group (Semesters 5–7)" maxWidth="max-w-md">
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setElecError(null);
            if (!newGrpName.trim() || !newGrpCurSemId) {
              setElecError('Select an elective semester and enter a group name.');
              return;
            }
            if (newGrpMin < 1 || newGrpMax < newGrpMin) {
              setElecError('Max selections must be greater than or equal to Min selections (min >= 1).');
              return;
            }
            if (newGrpStart && newGrpEnd && newGrpEnd < newGrpStart) {
              setElecError('Selection end date cannot be earlier than selection start date.');
              return;
            }
            if (newGrpStart && newGrpDeadline && newGrpDeadline < newGrpStart) {
              setElecError('Change deadline date cannot be earlier than selection start date.');
              return;
            }
            setElecSubmitting(true);
            try {
              await createElectiveGroupApi({
                curriculumSemesterId: newGrpCurSemId,
                name: newGrpName.trim(),
                minSelections: Number(newGrpMin),
                maxSelections: Number(newGrpMax),
                selectionStartDate: newGrpStart || undefined,
                selectionEndDate: newGrpEnd || undefined,
                changeDeadlineDate: newGrpDeadline || undefined,
              });
              setElecGroupModalOpen(false);
              await reloadAdminData();
              setToast('Elective group created.');
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to create elective group.';
              setElecError(msg);
              setToast(msg);
            } finally {
              setElecSubmitting(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          {elecError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{elecError}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Elective Semester <span className="text-red-500">*</span></label>
            <Select value={newGrpCurSemId} onChange={(e) => setNewGrpCurSemId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              {(state.curriculumSemesters ?? [])
                .filter((cs) => cs.hasElectives)
                .map((cs) => {
                  const st = (state.curriculumStructures ?? []).find((x) => x.id === cs.curriculumStructureId);
                  const br = state.branches.find((b) => b.id === st?.branchId);
                  return (
                    <option key={cs.id} value={cs.id}>
                      Semester {cs.semesterNumber} · {st?.name ?? 'Curriculum'}{br ? ` (${br.code})` : ''}
                    </option>
                  );
                })}
            </Select>
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Group Name <span className="text-red-500">*</span></label>
            <input value={newGrpName} onChange={(e) => setNewGrpName(e.target.value)} placeholder="e.g. Professional Elective - I" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Min Selections</label>
              <input type="number" min={1} max={4} value={newGrpMin} onChange={(e) => setNewGrpMin(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Max Selections</label>
              <input type="number" min={1} max={4} value={newGrpMax} onChange={(e) => setNewGrpMax(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Selection Start Date</label>
              <input type="date" value={newGrpStart} onChange={(e) => setNewGrpStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Selection End Date</label>
              <input type="date" value={newGrpEnd} onChange={(e) => setNewGrpEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="block font-semibold text-slate-600">Change Request Deadline (Optional)</label>
              <input type="date" value={newGrpDeadline} onChange={(e) => setNewGrpDeadline(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setElecGroupModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={elecSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{elecSubmitting ? 'Creating...' : 'Create Group'}</button>
          </div>
        </form>
      </Modal>

      {/* Map Elective Option Modal */}
      <Modal open={elecOptModalOpen} onClose={() => { if (!elecSubmitting) setElecOptModalOpen(false); }} title="Map Elective Subject to Group" maxWidth="max-w-md">
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setElecError(null);
            if (!newOptGroupId || !newOptSubId) {
              setElecError('Select both an elective group and an elective subject.');
              return;
            }
            const dupInGroup = (state.electiveOptions ?? []).some(
              (o) => o.electiveGroupId === newOptGroupId && o.subjectId === newOptSubId
            );
            if (dupInGroup) {
              setElecError('This elective subject is already mapped inside the selected group.');
              return;
            }
            if (newOptCap < 1) {
              setElecError('Option seat capacity must be at least 1.');
              return;
            }
            setElecSubmitting(true);
            try {
              await addElectiveOptionApi(newOptGroupId, {
                subjectId: newOptSubId,
                facultyId: newOptFacId || undefined,
                maxCapacity: Number(newOptCap) || 40,
              });
              setElecOptModalOpen(false);
              await reloadAdminData();
              setToast('Elective option mapped.');
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to map elective option.';
              setElecError(msg);
              setToast(msg);
            } finally {
              setElecSubmitting(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          {elecError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{elecError}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Elective Group <span className="text-red-500">*</span></label>
            <Select value={newOptGroupId} onChange={(e) => setNewOptGroupId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              {(state.electiveGroups ?? []).map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Elective Subject <span className="text-red-500">*</span></label>
            <Select value={newOptSubId} onChange={(e) => setNewOptSubId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              {state.subjects.filter((s) => s.isElective).map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Assigned Faculty</label>
              <Select value={newOptFacId} onChange={(e) => setNewOptFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Unassigned Faculty</option>
                {state.faculty.filter((f) => f.status === 'Active').map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Seat Capacity (1–500)</label>
              <input type="number" min={1} max={500} value={newOptCap} onChange={(e) => setNewOptCap(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setElecOptModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={elecSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{elecSubmitting ? 'Mapping...' : 'Map Option'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Curriculum Structure Modal */}
      <Modal
        open={Boolean(editingStruct)}
        onClose={() => { if (!editStructSubmitting) setEditingStruct(null); }}
        title={editingStruct ? `Edit Blueprint — ${editingStruct.name}` : 'Edit Blueprint'}
        maxWidth="max-w-md"
      >
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingStruct) return;
            if (!editStructName.trim() || !editStructReg.trim()) {
              setEditStructError('Both structure name and regulation code are required.');
              return;
            }
            setEditStructError(null);
            setEditStructSubmitting(true);
            try {
              await updateCurriculumStructureApi(editingStruct.id, {
                name: editStructName.trim(),
                regulationName: editStructReg.trim().toUpperCase(),
              });
              setEditingStruct(null);
              await reloadAdminData();
              setToast('Updated curriculum structure.');
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to update curriculum structure.';
              setEditStructError(msg);
              setToast(msg);
            } finally {
              setEditStructSubmitting(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          {editStructError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{editStructError}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Structure Name <span className="text-red-500">*</span></label>
            <input value={editStructName} onChange={(e) => setEditStructName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Regulation Code <span className="text-red-500">*</span></label>
            <input value={editStructReg} onChange={(e) => setEditStructReg(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setEditingStruct(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={editStructSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">
              {editStructSubmitting ? 'Saving...' : 'Save Blueprint'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Elective Group Modal */}
      <Modal
        open={Boolean(editingElecGroup)}
        onClose={() => { if (!elecSubmitting) setEditingElecGroup(null); }}
        title={editingElecGroup ? `Edit Elective Group — ${editingElecGroup.name}` : 'Edit Elective Group'}
        maxWidth="max-w-md"
      >
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingElecGroup) return;
            setElecError(null);
            if (!editGrpName.trim()) {
              setElecError('Group name is required.');
              return;
            }
            if (editGrpMin < 1 || editGrpMax < editGrpMin) {
              setElecError('Max selections must be >= Min selections (>= 1).');
              return;
            }
            if (editGrpStart && editGrpEnd && editGrpEnd < editGrpStart) {
              setElecError('Selection end date cannot precede start date.');
              return;
            }
            if (editGrpStart && editGrpDeadline && editGrpDeadline < editGrpStart) {
              setElecError('Change deadline date cannot precede start date.');
              return;
            }
            setElecSubmitting(true);
            try {
              await updateElectiveGroupApi(editingElecGroup.id, {
                name: editGrpName.trim(),
                minSelections: Number(editGrpMin),
                maxSelections: Number(editGrpMax),
                selectionStartDate: editGrpStart || null,
                selectionEndDate: editGrpEnd || null,
                changeDeadlineDate: editGrpDeadline || null,
              });
              setEditingElecGroup(null);
              await reloadAdminData();
              setToast('Elective group updated.');
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to update elective group.';
              setElecError(msg);
              setToast(msg);
            } finally {
              setElecSubmitting(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          {elecError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{elecError}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Group Name <span className="text-red-500">*</span></label>
            <input value={editGrpName} onChange={(e) => setEditGrpName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Min Selections</label>
              <input type="number" min={1} max={4} value={editGrpMin} onChange={(e) => setEditGrpMin(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Max Selections</label>
              <input type="number" min={1} max={4} value={editGrpMax} onChange={(e) => setEditGrpMax(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Selection Start Date</label>
              <input type="date" value={editGrpStart} onChange={(e) => setEditGrpStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Selection End Date</label>
              <input type="date" value={editGrpEnd} onChange={(e) => setEditGrpEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="block font-semibold text-slate-600">Change Request Deadline</label>
              <input type="date" value={editGrpDeadline} onChange={(e) => setEditGrpDeadline(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setEditingElecGroup(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={elecSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{elecSubmitting ? 'Saving...' : 'Save Group'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Elective Option Modal */}
      <Modal
        open={Boolean(editingElecOption)}
        onClose={() => { if (!elecSubmitting) setEditingElecOption(null); }}
        title="Edit Elective Option"
        maxWidth="max-w-sm"
      >
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingElecOption) return;
            setElecError(null);
            if (editOptCap < 1) {
              setElecError('Seat capacity must be at least 1.');
              return;
            }
            setElecSubmitting(true);
            try {
              await updateElectiveOptionApi(editingElecOption.id, {
                facultyId: editOptFacId || null,
                maxCapacity: Number(editOptCap),
              });
              setEditingElecOption(null);
              await reloadAdminData();
              setToast('Elective option updated.');
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to update elective option.';
              setElecError(msg);
              setToast(msg);
            } finally {
              setElecSubmitting(false);
            }
          }}
          className="space-y-4 text-xs"
        >
          {elecError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">{elecError}</div>}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Assigned Faculty</label>
            <Select value={editOptFacId} onChange={(e) => setEditOptFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">Unassigned Faculty</option>
              {state.faculty.filter((f) => f.status === 'Active').map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label className="block font-semibold text-slate-600">Seat Capacity (1–500)</label>
            <input type="number" min={1} max={500} value={editOptCap} onChange={(e) => setEditOptCap(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setEditingElecOption(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={elecSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">{elecSubmitting ? 'Saving...' : 'Save Option'}</button>
          </div>
        </form>
      </Modal>

      {/* Guarded Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleteSubmitting) setDeleteTarget(null); }}
        title={deleteTarget ? `Confirm Delete ${deleteTarget.entityLabel}` : 'Confirm Delete'}
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
              <p className="font-semibold">Are you sure you want to delete this {deleteTarget.entityLabel.toLowerCase()}?</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{deleteTarget.itemTitle}</p>
            </div>
            <p className="text-slate-600">{deleteTarget.warning}</p>
            {deleteError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                {deleteError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deleteSubmitting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteSubmitting}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleteSubmitting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Exam Centre Modal */}
      <Modal
        open={centreModalOpen}
        onClose={() => { if (!centreSubmitting) setCentreModalOpen(false); }}
        title={editingCentre ? `Edit Exam Centre — ${editingCentre.code}` : 'Add Examination Centre'}
        maxWidth="max-w-lg"
      >
        <form noValidate onSubmit={handleSaveCentre} className="space-y-4 text-xs">
          {centreError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">{centreError}</div>}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block font-semibold text-slate-600">Centre Code <span className="text-red-500">*</span></label>
                <input value={centreCode} onChange={(e) => { setCentreCode(e.target.value); setCentreError(null); }} placeholder="e.g. MAIN" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="block font-semibold text-slate-600">Centre Name <span className="text-red-500">*</span></label>
                <input value={centreName} onChange={(e) => { setCentreName(e.target.value); setCentreError(null); }} placeholder="e.g. Ashoka Main Campus" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600">Campus / Location Address <span className="text-red-500">*</span></label>
              <input value={centreAddr} onChange={(e) => { setCentreAddr(e.target.value); setCentreError(null); }} placeholder="e.g. Block A, Main Academic Complex" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setCentreModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={centreSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
              {centreSubmitting ? 'Saving...' : editingCentre ? 'Save Centre' : 'Create Centre'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Exam Room Modal */}
      <Modal
        open={roomModalOpen}
        onClose={() => { if (!roomSubmitting) setRoomModalOpen(false); }}
        title={editingRoom ? `Edit Exam Room — ${editingRoom.roomNumber}` : 'Add Examination Room'}
        maxWidth="max-w-lg"
      >
        <form noValidate onSubmit={handleSaveRoom} className="space-y-4 text-xs">
          {roomError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">{roomError}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="room-num" className="block font-semibold text-slate-600">Room Number <span className="text-red-500">*</span></label>
              <input id="room-num" name="roomNum" value={roomNum} onChange={(e) => { setRoomNum(e.target.value); setRoomError(null); }} placeholder="e.g. C-301" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-centre" className="block font-semibold text-slate-600">Exam Centre</label>
              <Select id="room-centre" value={roomCentreId} onChange={(e) => { setRoomCentreId(e.target.value); setRoomError(null); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Unassigned / General Pool</option>
                {examCentres.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label htmlFor="room-bldg" className="block font-semibold text-slate-600">Building <span className="text-red-500">*</span></label>
              <input id="room-bldg" name="roomBldg" value={roomBldg} onChange={(e) => { setRoomBldg(e.target.value); setRoomError(null); }} placeholder="e.g. Academic Block A" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-floor" className="block font-semibold text-slate-600">Floor</label>
              <input id="room-floor" name="roomFloor" value={roomFloor} onChange={(e) => { setRoomFloor(e.target.value); setRoomError(null); }} placeholder="e.g. Floor 1" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-rows" className="block font-semibold text-slate-600">Grid Rows (1–20)</label>
              <input
                id="room-rows"
                name="roomRows"
                type="number"
                min={1}
                max={20}
                value={roomRows}
                onChange={(e) => {
                  const r = Number(e.target.value);
                  setRoomRows(r);
                  setRoomCap(Math.max(1, r) * Math.max(1, roomCols));
                  setRoomError(null);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-cols" className="block font-semibold text-slate-600">Grid Columns (1–20)</label>
              <input
                id="room-cols"
                name="roomCols"
                type="number"
                min={1}
                max={20}
                value={roomCols}
                onChange={(e) => {
                  const c = Number(e.target.value);
                  setRoomCols(c);
                  setRoomCap(Math.max(1, roomRows) * Math.max(1, c));
                  setRoomError(null);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-cap" className="block font-semibold text-slate-600">
                Usable Capacity (Max {Math.max(1, roomRows) * Math.max(1, roomCols)})
              </label>
              <input
                id="room-cap"
                name="roomCap"
                type="number"
                min={1}
                max={Math.max(1, roomRows) * Math.max(1, roomCols)}
                value={roomCap}
                onChange={(e) => { setRoomCap(Number(e.target.value)); setRoomError(null); }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="room-status" className="block font-semibold text-slate-600">Room Status</label>
              <Select id="room-status" value={roomStatus} onChange={(e) => setRoomStatus(e.target.value as 'Available' | 'Maintenance')} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="Available">Available</option>
                <option value="Maintenance">Maintenance</option>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <label htmlFor="room-accessible" className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input id="room-accessible" name="roomAccessible" type="checkbox" checked={roomAccessible} onChange={(e) => setRoomAccessible(e.target.checked)} />
              Wheelchair Accessible Entrance / Ground-Level Access
            </label>
            <Badge tone="blue">{Math.max(1, roomRows) * Math.max(1, roomCols)} Grid Seats</Badge>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setRoomModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" disabled={roomSubmitting} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
              {roomSubmitting ? 'Saving...' : editingRoom ? 'Save Room' : 'Add Room'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
