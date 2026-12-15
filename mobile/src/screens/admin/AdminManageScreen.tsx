import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  KeyRound,
  Lock,
  LogOut,
  Search,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react-native';
import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { AdminStackParamList, AdminTabParamList } from '../../navigation/types';
import {
  STRONG_PASSWORD_MESSAGE,
  STRONG_PASSWORD_REGEX,
} from '../../security/passwordPolicy';
import { parkingApi, sessionsApi, usersApi, vehiclesApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import {
  AdminUserListItem,
  ParkingSessionItem,
  UserRole,
  VehicleItem,
} from '../../types/api';
import {
  extractApiError,
  formatUtcToLocal,
  formatVehicleTypeLabel,
  getInitials,
} from '../../utils/formatters';

type Section = 'USERS' | 'VEHICLES' | 'PARKING';
type Props = CompositeScreenProps<
  BottomTabScreenProps<AdminTabParamList, 'Manage'>,
  NativeStackScreenProps<AdminStackParamList>
>;

type DetailItem =
  | { kind: 'USER'; data: AdminUserListItem }
  | { kind: 'VEHICLE'; data: VehicleItem }
  | { kind: 'PARKING'; data: ParkingSessionItem };

type PendingAction =
  | {
      kind: 'LOCK';
      target: AdminUserListItem;
      nextStatus: 'ACTIVE' | 'LOCKED';
      clearTempOnly?: boolean;
    }
  | { kind: 'REVOKE'; target: AdminUserListItem };

function isTemporarilyLocked(u: AdminUserListItem): boolean {
  return Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now());
}

export function AdminManageScreen({ navigation }: Props) {
  const { user: currentAdmin } = useAuth();
  const queryClient = useQueryClient();

  const [section, setSection] = useState<Section>('USERS');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [detailItem, setDetailItem] = useState<DetailItem | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUserListItem | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [resetFormError, setResetFormError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', page, roleFilter, search],
    queryFn: () =>
      usersApi.list({
        page,
        limit: 20,
        role: roleFilter === 'ALL' ? undefined : roleFilter,
        search: search.trim() || undefined,
      }),
    enabled: section === 'USERS',
    placeholderData: (previous) => previous,
  });

  const vehiclesQuery = useQuery({
    queryKey: ['admin', 'vehicles', page, search],
    queryFn: () =>
      vehiclesApi.list({
        page,
        limit: 20,
        includeArchived: true,
        search: search.trim() || undefined,
      }),
    enabled: section === 'VEHICLES',
    placeholderData: (previous) => previous,
  });

  const parkingQuery = useQuery({
    queryKey: ['admin', 'parking', page, search],
    queryFn: () =>
      parkingApi.listHistory({
        page,
        limit: 20,
        search: search.trim() || undefined,
      }),
    enabled: section === 'PARKING',
    placeholderData: (previous) => previous,
  });

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      email: string;
      status: 'ACTIVE' | 'LOCKED';
    }) => usersApi.updateStatus(id, { status, reason: `Admin action (${status})` }),
    onSuccess: (updated, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      setPendingAction(null);
      setDetailItem((prev) =>
        prev?.kind === 'USER' && prev.data.id === updated.id
          ? {
              kind: 'USER',
              data: {
                ...prev.data,
                status: updated.status,
                failedLoginCount: variables.status === 'ACTIVE' ? 0 : prev.data.failedLoginCount,
                lockedUntil: variables.status === 'ACTIVE' ? null : prev.data.lockedUntil,
                updatedAt: updated.updatedAt,
              },
            }
          : prev,
      );
      setActionBanner({
        type: 'success',
        message:
          variables.status === 'LOCKED'
            ? `Đã khóa tài khoản "${variables.email}" và thu hồi các phiên đang hoạt động.`
            : `Đã mở khóa / gỡ khóa tạm cho tài khoản "${variables.email}".`,
      });
    },
    onError: (err) => {
      setPendingAction(null);
      setActionBanner({
        type: 'error',
        message: extractApiError(err).message,
      });
    },
  });

  const revokeSessionsMutation = useMutation({
    mutationFn: ({ userId }: { userId: string; email: string }) =>
      sessionsApi.adminRevokeUser(userId),
    onSuccess: (res, variables) => {
      setPendingAction(null);
      setActionBanner({
        type: 'success',
        message: `Đã thu hồi ${res.revokedCount} phiên đăng nhập của "${variables.email}".`,
      });
    },
    onError: (err) => {
      setPendingAction(null);
      setActionBanner({
        type: 'error',
        message: extractApiError(err).message,
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({
      userId,
      newPassword,
      reason,
    }: {
      userId: string;
      email: string;
      newPassword: string;
      reason?: string;
    }) => usersApi.adminResetPassword(userId, { newPassword, reason }),
    onSuccess: (res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      setResetTarget(null);
      setResetNewPassword('');
      setResetReason('');
      setResetFormError(null);
      setActionBanner({
        type: 'success',
        message: `Đã cấp lại mật khẩu mới cho "${variables.email}" và thu hồi ${res.revokedSessionsCount} phiên đăng nhập cũ.`,
      });
    },
    onError: (err) => {
      setResetFormError(extractApiError(err).message);
    },
  });

  const isMutating =
    statusMutation.isPending ||
    revokeSessionsMutation.isPending ||
    resetPasswordMutation.isPending;

  const openResetModal = (target: AdminUserListItem) => {
    setResetTarget(target);
    setResetNewPassword('');
    setResetReason('');
    setResetFormError(null);
  };

  const handleConfirmResetPassword = () => {
    if (!resetTarget || isMutating) {
      return;
    }
    if (!STRONG_PASSWORD_REGEX.test(resetNewPassword)) {
      setResetFormError(STRONG_PASSWORD_MESSAGE);
      return;
    }
    setResetFormError(null);
    resetPasswordMutation.mutate({
      userId: resetTarget.id,
      email: resetTarget.email,
      newPassword: resetNewPassword,
      reason: resetReason.trim() || undefined,
    });
  };

  const handleConfirmAction = () => {
    if (!pendingAction || isMutating) {
      return;
    }
    if (pendingAction.kind === 'LOCK') {
      statusMutation.mutate({
        id: pendingAction.target.id,
        email: pendingAction.target.email,
        status: pendingAction.nextStatus,
      });
    } else {
      revokeSessionsMutation.mutate({
        userId: pendingAction.target.id,
        email: pendingAction.target.email,
      });
    }
  };

  const handleRefresh = () => {
    if (section === 'USERS') void usersQuery.refetch();
    if (section === 'VEHICLES') void vehiclesQuery.refetch();
    if (section === 'PARKING') void parkingQuery.refetch();
  };

  const switchSection = (next: Section) => {
    setSection(next);
    setPage(1);
    setActionBanner(null);
  };

  const isRefetching =
    usersQuery.isRefetching || vehiclesQuery.isRefetching || parkingQuery.isRefetching;

  const activeMeta =
    section === 'USERS'
      ? usersQuery.data?.meta
      : section === 'VEHICLES'
        ? vehiclesQuery.data?.meta
        : parkingQuery.data?.meta;

  return (
    <ScreenContainer refreshing={isRefetching} onRefresh={handleRefresh}>
      <PageHeader
        brandLabel="Quản trị"
        title="Quản trị dữ liệu"
        subtitle="Tài khoản, phương tiện và lịch sử gửi xe"
        rightAction={
          <AppButton
            title="Tạo STAFF"
            onPress={() => navigation.navigate('CreateStaff')}
            icon={<UserPlus size={16} color="#FFFFFF" />}
            style={styles.createStaffBtn}
          />
        }
      />

      <View style={styles.segmentRow}>
        {(['USERS', 'VEHICLES', 'PARKING'] as Section[]).map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => switchSection(tab)}
            style={[styles.segmentBtn, section === tab && styles.segmentActive]}
            accessibilityLabel={
              tab === 'USERS'
                ? 'Xem danh sách tài khoản'
                : tab === 'VEHICLES'
                  ? 'Xem danh sách phương tiện'
                  : 'Xem danh sách lượt gửi'
            }
          >
            <Text style={[styles.segmentText, section === tab && styles.segmentTextActive]}>
              {tab === 'USERS' ? 'Tài khoản' : tab === 'VEHICLES' ? 'Phương tiện' : 'Lượt gửi'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.searchBox}>
        <Search size={18} color={colors.textSubtle} />
        <TextInput
          value={search}
          onChangeText={(text) => {
            setSearch(text);
            setPage(1);
          }}
          placeholder={
            section === 'USERS' ? 'Tìm theo tên hoặc email...' : 'Tìm theo biển số xe...'
          }
          placeholderTextColor={colors.textSubtle}
          autoCapitalize={section === 'USERS' ? 'none' : 'characters'}
          style={styles.searchInput}
        />
        {search.length > 0 ? (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => {
              setSearch('');
              setPage(1);
            }}
            accessibilityLabel="Xóa từ khóa tìm kiếm"
          >
            <X size={16} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {actionBanner ? (
        <View
          style={[
            styles.feedbackBanner,
            actionBanner.type === 'success' ? styles.bannerSuccess : styles.bannerError,
          ]}
        >
          {actionBanner.type === 'success' ? (
            <CheckCircle2 size={18} color={colors.success} />
          ) : (
            <AlertCircle size={18} color={colors.error} />
          )}
          <Text
            style={[
              styles.bannerText,
              { color: actionBanner.type === 'success' ? colors.success : colors.error },
            ]}
          >
            {actionBanner.message}
          </Text>
        </View>
      ) : null}

      {section === 'USERS' ? (
        <>
          <View style={styles.filterRow}>
            {(['ALL', 'CUSTOMER', 'STAFF', 'ADMIN'] as const).map((r) => (
              <TouchableOpacity
                key={r}
                onPress={() => {
                  setRoleFilter(r);
                  setPage(1);
                }}
                style={[styles.chip, roleFilter === r && styles.chipActive]}
              >
                <Text style={[styles.chipText, roleFilter === r && styles.chipTextActive]}>
                  {r === 'ALL' ? 'Tất cả' : r}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {usersQuery.isLoading && !usersQuery.data ? (
            <LoadingView message="Đang tải tài khoản..." skeletonCount={4} />
          ) : usersQuery.isError && !usersQuery.data ? (
            <ErrorView
              message={extractApiError(usersQuery.error).message}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : (usersQuery.data?.data.length ?? 0) === 0 ? (
            <EmptyView title="Không có tài khoản" description="Thử thay đổi từ khóa hoặc bộ lọc." />
          ) : (
            <View style={styles.listGap}>
              {usersQuery.data?.data.map((u) => (
                <View key={u.id} style={[styles.card, elevation.card]}>
                  <TouchableOpacity
                    style={styles.rowTapArea}
                    onPress={() => setDetailItem({ kind: 'USER', data: u })}
                    activeOpacity={0.75}
                    accessibilityLabel={`Xem chi tiết tài khoản ${u.email}`}
                  >
                    <View style={styles.userRow}>
                      <View style={styles.userAvatar}>
                        <Text style={styles.userAvatarText}>{getInitials(u.fullName)}</Text>
                      </View>
                      <View style={styles.rowMain}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {u.fullName}
                          </Text>
                          <ChevronRight size={16} color={colors.textSubtle} />
                        </View>
                        <Text style={styles.meta} numberOfLines={1}>
                          {u.email}
                        </Text>
                        <View style={styles.badgesRow}>
                          <StatusBadge label={u.role} tone="primary" />
                          <StatusBadge
                            label={u.status === 'ACTIVE' ? 'HOẠT ĐỘNG' : 'BỊ KHÓA'}
                            tone={u.status === 'ACTIVE' ? 'success' : 'error'}
                          />
                          {u.status === 'ACTIVE' && isTemporarilyLocked(u) ? (
                            <StatusBadge label="KHÓA TẠM" tone="warning" />
                          ) : null}
                          {u.phoneMasked ? (
                            <Text style={styles.metaInline}>{u.phoneMasked}</Text>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {u.id !== currentAdmin?.id ? (
                    <View style={styles.actionsRow}>
                      {u.status === 'ACTIVE' && isTemporarilyLocked(u) ? (
                        <AppButton
                          title="Gỡ khóa tạm"
                          variant="outline"
                          style={styles.actionBtn}
                          disabled={isMutating}
                          onPress={() =>
                            setPendingAction({
                              kind: 'LOCK',
                              target: u,
                              nextStatus: 'ACTIVE',
                              clearTempOnly: true,
                            })
                          }
                          icon={<Unlock size={15} color={colors.primary} />}
                        />
                      ) : null}
                      <AppButton
                        title={u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                        variant={u.status === 'ACTIVE' ? 'danger' : 'outline'}
                        style={styles.actionBtn}
                        disabled={isMutating}
                        onPress={() =>
                          setPendingAction({
                            kind: 'LOCK',
                            target: u,
                            nextStatus: u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
                          })
                        }
                        icon={
                          u.status === 'ACTIVE' ? (
                            <Lock size={15} color="#FFFFFF" />
                          ) : (
                            <Unlock size={15} color={colors.primary} />
                          )
                        }
                      />
                      <AppButton
                        title="Cấp lại MK"
                        variant="outline"
                        style={styles.actionBtn}
                        disabled={isMutating}
                        onPress={() => openResetModal(u)}
                        icon={<KeyRound size={15} color={colors.primary} />}
                      />
                      <AppButton
                        title="Thu hồi phiên"
                        variant="secondary"
                        style={styles.actionBtn}
                        disabled={isMutating}
                        onPress={() => setPendingAction({ kind: 'REVOKE', target: u })}
                        icon={<LogOut size={15} color={colors.primaryDark} />}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </>
      ) : section === 'VEHICLES' ? (
        vehiclesQuery.isLoading && !vehiclesQuery.data ? (
          <LoadingView message="Đang tải phương tiện..." skeletonCount={4} />
        ) : vehiclesQuery.isError && !vehiclesQuery.data ? (
          <ErrorView
            message={extractApiError(vehiclesQuery.error).message}
            onRetry={() => void vehiclesQuery.refetch()}
          />
        ) : (vehiclesQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyView title="Không có phương tiện" description="Chưa có xe phù hợp bộ lọc." />
        ) : (
          <View style={styles.listGap}>
            {vehiclesQuery.data?.data.map((v) => (
              <TouchableOpacity
                key={v.id}
                style={[styles.card, elevation.card]}
                onPress={() => setDetailItem({ kind: 'VEHICLE', data: v })}
                activeOpacity={0.75}
                accessibilityLabel={`Xem chi tiết xe ${v.licensePlateRaw}`}
              >
                <View style={styles.rowBetween}>
                  <LicensePlateBadge plate={v.licensePlateRaw} size="sm" />
                  <View style={styles.badgesRow}>
                    <StatusBadge
                      label={
                        v.archivedAt ? 'NGỪNG DÙNG' : v.activeSession ? 'ĐANG GỬI' : 'HOẠT ĐỘNG'
                      }
                      tone={v.archivedAt ? 'neutral' : v.activeSession ? 'primary' : 'success'}
                    />
                    <ChevronRight size={16} color={colors.textSubtle} />
                  </View>
                </View>
                <Text style={styles.meta}>
                  {formatVehicleTypeLabel(v.vehicleType)}
                  {v.brand ? ` · ${v.brand}` : ''}
                  {v.color ? ` · ${v.color}` : ''}
                </Text>
                {v.owner ? (
                  <Text style={styles.meta} numberOfLines={1}>
                    Chủ xe: {v.owner.fullName}
                  </Text>
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        )
      ) : parkingQuery.isLoading && !parkingQuery.data ? (
        <LoadingView message="Đang tải lượt gửi xe..." skeletonCount={4} />
      ) : parkingQuery.isError && !parkingQuery.data ? (
        <ErrorView
          message={extractApiError(parkingQuery.error).message}
          onRetry={() => void parkingQuery.refetch()}
        />
      ) : (parkingQuery.data?.data.length ?? 0) === 0 ? (
        <EmptyView title="Không có lượt gửi" description="Chưa có lượt gửi xe nào." />
      ) : (
        <View style={styles.listGap}>
          {parkingQuery.data?.data.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.card, elevation.card]}
              onPress={() => setDetailItem({ kind: 'PARKING', data: p })}
              activeOpacity={0.75}
              accessibilityLabel={`Xem chi tiết lượt gửi ${p.vehicle.licensePlateRaw}`}
            >
              <View style={styles.rowBetween}>
                <LicensePlateBadge plate={p.vehicle.licensePlateRaw} size="sm" />
                <View style={styles.badgesRow}>
                  <StatusBadge
                    label={
                      p.status === 'PARKING'
                        ? 'ĐANG GỬI'
                        : p.status === 'COMPLETED'
                          ? 'HOÀN TẤT'
                          : 'ĐÃ HỦY'
                    }
                    tone={
                      p.status === 'PARKING'
                        ? 'primary'
                        : p.status === 'COMPLETED'
                          ? 'success'
                          : 'error'
                    }
                  />
                  <ChevronRight size={16} color={colors.textSubtle} />
                </View>
              </View>
              <Text style={styles.meta}>Chủ xe: {p.customer.fullName}</Text>
              <Text style={styles.meta}>
                Vào: {formatUtcToLocal(p.checkInAt)}
                {p.checkOutAt ? ` · Ra: ${formatUtcToLocal(p.checkOutAt)}` : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {activeMeta && activeMeta.totalPages > 1 ? (
        <View style={styles.pagination}>
          <AppButton
            title="Trước"
            variant="outline"
            disabled={page <= 1 || isRefetching}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
            style={styles.pageBtn}
          />
          <Text style={styles.pageText}>
            Trang {page} / {activeMeta.totalPages} ({activeMeta.total})
          </Text>
          <AppButton
            title="Sau"
            variant="outline"
            disabled={page >= activeMeta.totalPages || isRefetching}
            onPress={() => setPage((p) => p + 1)}
            style={styles.pageBtn}
          />
        </View>
      ) : null}

      <Modal
        visible={Boolean(detailItem)}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailItem(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {detailItem?.kind === 'USER'
                  ? 'Chi tiết tài khoản'
                  : detailItem?.kind === 'VEHICLE'
                    ? 'Chi tiết phương tiện'
                    : 'Chi tiết lượt gửi xe'}
              </Text>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setDetailItem(null)}
                accessibilityLabel="Đóng chi tiết"
              >
                <X size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            {detailItem?.kind === 'USER' ? (
              <View style={styles.detailBody}>
                <Text style={styles.detailHeading}>{detailItem.data.fullName}</Text>
                <Text style={styles.detailLine}>Email: {detailItem.data.email}</Text>
                <Text style={styles.detailLine}>Vai trò: {detailItem.data.role}</Text>
                <Text style={styles.detailLine}>
                  Trạng thái: {detailItem.data.status === 'ACTIVE' ? 'Hoạt động' : 'Bị khóa'}
                </Text>
                {isTemporarilyLocked(detailItem.data) ? (
                  <Text style={styles.detailLine}>
                    Khóa tạm Brute-force: Đến {formatUtcToLocal(detailItem.data.lockedUntil)} (
                    {detailItem.data.failedLoginCount ?? 0} lần nhập sai)
                  </Text>
                ) : (detailItem.data.failedLoginCount ?? 0) > 0 ? (
                  <Text style={styles.detailLine}>
                    Số lần nhập sai gần nhất: {detailItem.data.failedLoginCount}
                  </Text>
                ) : null}
                <Text style={styles.detailLine}>
                  Số điện thoại: {detailItem.data.phoneMasked ?? 'Chưa cập nhật'}
                </Text>
                <Text style={styles.detailLine}>
                  Ngày tạo: {formatUtcToLocal(detailItem.data.createdAt)}
                </Text>

                {detailItem.data.id !== currentAdmin?.id ? (
                  <View style={styles.modalActions}>
                    {detailItem.data.status === 'ACTIVE' &&
                    isTemporarilyLocked(detailItem.data) ? (
                      <AppButton
                        title="Gỡ khóa tạm ngay"
                        variant="outline"
                        disabled={isMutating}
                        onPress={() => {
                          const target = detailItem.data;
                          setDetailItem(null);
                          setPendingAction({
                            kind: 'LOCK',
                            target,
                            nextStatus: 'ACTIVE',
                            clearTempOnly: true,
                          });
                        }}
                      />
                    ) : null}
                    <AppButton
                      title={
                        detailItem.data.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'
                      }
                      variant={detailItem.data.status === 'ACTIVE' ? 'danger' : 'primary'}
                      disabled={isMutating}
                      onPress={() => {
                        const target = detailItem.data;
                        setDetailItem(null);
                        setPendingAction({
                          kind: 'LOCK',
                          target,
                          nextStatus: target.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
                        });
                      }}
                    />
                    <AppButton
                      title="Cấp lại mật khẩu mới (khi quên MK)"
                      variant="outline"
                      disabled={isMutating}
                      onPress={() => {
                        const target = detailItem.data;
                        setDetailItem(null);
                        openResetModal(target);
                      }}
                    />
                    <AppButton
                      title="Thu hồi mọi phiên đăng nhập"
                      variant="secondary"
                      disabled={isMutating}
                      onPress={() => {
                        const target = detailItem.data;
                        setDetailItem(null);
                        setPendingAction({ kind: 'REVOKE', target });
                      }}
                    />
                  </View>
                ) : null}
              </View>
            ) : detailItem?.kind === 'VEHICLE' ? (
              <View style={styles.detailBody}>
                <Text style={styles.detailPlate}>{detailItem.data.licensePlateRaw}</Text>
                <Text style={styles.detailLine}>
                  Loại xe: {formatVehicleTypeLabel(detailItem.data.vehicleType)}
                </Text>
                <Text style={styles.detailLine}>
                  Hãng / Màu: {detailItem.data.brand || '—'} · {detailItem.data.color || '—'}
                </Text>
                <Text style={styles.detailLine}>
                  Trạng thái:{' '}
                  {detailItem.data.archivedAt
                    ? 'Ngừng sử dụng'
                    : detailItem.data.activeSession
                      ? 'Đang gửi trong bãi'
                      : 'Hoạt động'}
                </Text>
                {detailItem.data.owner ? (
                  <Text style={styles.detailLine}>
                    Chủ xe: {detailItem.data.owner.fullName} ({detailItem.data.owner.email})
                  </Text>
                ) : null}
                <Text style={styles.detailLine}>
                  Đăng ký lúc: {formatUtcToLocal(detailItem.data.createdAt)}
                </Text>
              </View>
            ) : detailItem?.kind === 'PARKING' ? (
              <View style={styles.detailBody}>
                <Text style={styles.detailPlate}>{detailItem.data.vehicle.licensePlateRaw}</Text>
                <Text style={styles.detailLine}>
                  Chủ xe: {detailItem.data.customer.fullName}
                </Text>
                <Text style={styles.detailLine}>
                  Loại xe: {formatVehicleTypeLabel(detailItem.data.vehicle.vehicleType)}
                </Text>
                <Text style={styles.detailLine}>
                  Biển số ghi nhận vào: {detailItem.data.licensePlateAtCheckIn}
                </Text>
                <Text style={styles.detailLine}>
                  Giờ vào: {formatUtcToLocal(detailItem.data.checkInAt)}
                </Text>
                <Text style={styles.detailLine}>
                  Giờ ra:{' '}
                  {detailItem.data.checkOutAt
                    ? formatUtcToLocal(detailItem.data.checkOutAt)
                    : 'Chưa rời bãi'}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(resetTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!resetPasswordMutation.isPending) setResetTarget(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cấp lại mật khẩu trực tiếp</Text>
              <TouchableOpacity
                style={styles.closeBtn}
                disabled={resetPasswordMutation.isPending}
                onPress={() => setResetTarget(null)}
                accessibilityLabel="Đóng hộp thoại cấp lại mật khẩu"
              >
                <X size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            {resetTarget ? (
              <View style={styles.detailBody}>
                <Text style={styles.detailHeading}>{resetTarget.fullName}</Text>
                <Text style={styles.detailLine}>
                  Tài khoản: {resetTarget.email} ({resetTarget.role})
                </Text>
                <Text style={styles.detailLine}>
                  Lưu ý: Chỉ thực hiện sau khi đã đối chiếu giấy tờ/thông tin chủ tài khoản. Toàn bộ
                  phiên đăng nhập cũ sẽ tự động bị thu hồi.
                </Text>

                {resetFormError ? (
                  <View style={[styles.feedbackBanner, styles.bannerError]}>
                    <AlertCircle size={18} color={colors.error} />
                    <Text style={[styles.bannerText, { color: colors.error }]}>
                      {resetFormError}
                    </Text>
                  </View>
                ) : null}

                <AppInput
                  label="Mật khẩu tạm mới"
                  placeholder="Ví dụ: TempPark#2026"
                  helperText="Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt."
                  isPassword
                  autoCapitalize="none"
                  value={resetNewPassword}
                  onChangeText={setResetNewPassword}
                />

                <AppInput
                  label="Ghi chú xác minh (tùy chọn)"
                  placeholder="Ví dụ: Đã đối chiếu CCCD / thẻ cư dân tại quầy"
                  value={resetReason}
                  onChangeText={setResetReason}
                />

                <View style={styles.modalActions}>
                  <AppButton
                    title={
                      resetPasswordMutation.isPending
                        ? 'Đang cập nhật...'
                        : 'Xác nhận cấp lại mật khẩu'
                    }
                    onPress={handleConfirmResetPassword}
                    loading={resetPasswordMutation.isPending}
                    disabled={resetPasswordMutation.isPending || !resetNewPassword}
                  />
                  <AppButton
                    title="Hủy"
                    variant="outline"
                    disabled={resetPasswordMutation.isPending}
                    onPress={() => setResetTarget(null)}
                  />
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={Boolean(pendingAction)}
        title={
          pendingAction?.kind === 'REVOKE'
            ? 'Thu hồi toàn bộ phiên đăng nhập'
            : pendingAction?.clearTempOnly
              ? 'Gỡ khóa tạm tài khoản'
              : pendingAction?.nextStatus === 'LOCKED'
                ? 'Khóa tài khoản người dùng'
                : 'Mở khóa tài khoản người dùng'
        }
        message={
          pendingAction?.kind === 'REVOKE'
            ? `Tất cả thiết bị đang đăng nhập của "${pendingAction.target.fullName}" sẽ bị buộc đăng xuất ngay.`
            : pendingAction?.clearTempOnly
              ? `Xóa bộ đếm nhập sai mật khẩu và gỡ khóa tạm ngay cho "${pendingAction.target.fullName}"?`
              : pendingAction?.nextStatus === 'LOCKED'
                ? `Khóa tài khoản của "${pendingAction.target.fullName}"? Người dùng sẽ bị thu hồi mọi phiên hiện tại và không thể đăng nhập.`
                : `Mở khóa để "${pendingAction?.target.fullName}" có thể đăng nhập lại?`
        }
        detailBadge={pendingAction?.target.email}
        confirmLabel={
          pendingAction?.kind === 'REVOKE'
            ? 'Thu hồi phiên'
            : pendingAction?.clearTempOnly
              ? 'Gỡ khóa tạm'
              : pendingAction?.nextStatus === 'LOCKED'
                ? 'Khóa tài khoản'
                : 'Mở khóa'
        }
        destructive={
          pendingAction?.kind === 'REVOKE' || pendingAction?.nextStatus === 'LOCKED'
        }
        loading={isMutating}
        onCancel={() => {
          if (!isMutating) {
            setPendingAction(null);
          }
        }}
        onConfirm={handleConfirmAction}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  createStaffBtn: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.md,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: colors.surface,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  segmentTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  searchBox: {
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    minHeight: 46,
    fontSize: 15,
    color: colors.text,
  },
  clearBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackBanner: {
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  bannerSuccess: {
    backgroundColor: colors.successSoft,
  },
  bannerError: {
    backgroundColor: colors.errorSoft,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  chipTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  listGap: {
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
  },
  rowTapArea: {
    minHeight: 48,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  userAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
  },
  rowMain: {
    flex: 1,
    gap: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  plateTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0.6,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
  },
  meta: {
    fontSize: 13,
    color: colors.textMuted,
  },
  metaInline: {
    fontSize: 12,
    color: colors.textMuted,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  pageBtn: {
    minWidth: 92,
  },
  pageText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 29, 50, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBody: {
    gap: spacing.xs,
  },
  detailHeading: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  detailPlate: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.navy,
    letterSpacing: 1,
    marginBottom: spacing.xs,
  },
  detailLine: {
    fontSize: 14,
    color: colors.text,
    lineHeight: 20,
  },
  modalActions: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
});
