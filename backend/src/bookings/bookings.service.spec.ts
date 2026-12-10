import { Test, TestingModule } from '@nestjs/testing';

import {
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';

import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import { BookingsService } from './bookings.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('BookingsService', () => {
  let service: BookingsService;

  const organizerId =
    '11111111-1111-4111-8111-111111111111';

  const bookingId =
    '22222222-2222-4222-8222-222222222222';

  const participantId =
    '33333333-3333-4333-8333-333333333333';

  const startTime = new Date('2099-06-15T17:00:00Z');
  const endTime = new Date('2099-06-15T19:00:00Z');

  const mockBooking = {
    id: bookingId,
    organizerId,
    title: 'Dinner with friends',
    description: null,
    location: null,
    type: 'GROUP',
    status: 'DRAFT',
    startTime,
    endTime,
    participants: [],
  };


const mockParticipant = {
  id: '44444444-4444-4444-8444-444444444444',
  bookingId,
  userId: participantId,
  status: 'INVITED',
  isRequired: true,
  responseNote: null,
  respondedAt: null,
  withdrawnAt: null,
};

const mockUser = {
  id: participantId,
  isActive: true,
};

const pendingBooking = {
  ...mockBooking,
  status: 'PENDING',
};

const confirmedBooking = {
  ...mockBooking,
  status: 'CONFIRMED',
};





  const mockPrisma = {
    booking: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },

    bookingParticipant: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },

    bookingHistory: {
      create: vi.fn(),
      findMany: vi.fn(),
    },

    busyPeriod: {
      findMany: vi.fn(),
    },

    calendarEvent: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },

    user: {
      findUnique: vi.fn(),
      count: vi.fn(),
    },

    $transaction: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    mockPrisma.busyPeriod.findMany.mockResolvedValue([]);

    mockPrisma.$transaction.mockImplementation(
      async (callback) => callback(mockPrisma),
    );

    mockPrisma.bookingHistory.create.mockResolvedValue({
      id: 'history-1',
    });

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          BookingsService,
          {
            provide: PrismaService,
            useValue: mockPrisma,
          },
        ],
      }).compile();

    service = module.get<BookingsService>(
      BookingsService,
    );
  });

  // UT027
  it('UT027 - should create a draft booking', async () => {
    mockPrisma.booking.create.mockResolvedValue(
      mockBooking,
    );

    const result = await service.createBooking(
      organizerId,
      {
        title: 'Dinner with friends',
        type: 'GROUP',
        startTime,
        endTime,
      },
    );

    expect(result).toEqual(mockBooking);

    expect(mockPrisma.booking.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizerId,
          title: 'Dinner with friends',
          type: 'GROUP',
          status: 'DRAFT',
          startTime,
          endTime,
        }),
      });

    expect(mockPrisma.$transaction)
      .toHaveBeenCalledTimes(1);
  });

  // UT028
  it('UT028 - should create booking history', async () => {
    mockPrisma.booking.create.mockResolvedValue(
      mockBooking,
    );

    await service.createBooking(organizerId, {
      title: 'Dinner with friends',
      type: 'GROUP',
      startTime,
      endTime,
    });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          bookingId,
          actorId: organizerId,
          actorType: 'USER',
          action: 'CREATED',
          newStatus: 'DRAFT',
        }),
      });
  });

  // UT029
  it('UT029 - should trim the booking title', async () => {
    mockPrisma.booking.create.mockResolvedValue(
      mockBooking,
    );

    await service.createBooking(organizerId, {
      title: '  Dinner with friends  ',
      type: 'GROUP',
    });

    expect(mockPrisma.booking.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: 'Dinner with friends',
        }),
      });
  });

  // UT030
  it('UT030 - should reject an empty title', async () => {
    await expect(
      service.createBooking(organizerId, {
        title: '   ',
        type: 'GROUP',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.create)
      .not.toHaveBeenCalled();
  });

  // UT031
  it('UT031 - should reject reversed appointment times', async () => {
    await expect(
      service.createBooking(organizerId, {
        title: 'Invalid appointment',
        type: 'PERSONAL',
        startTime: endTime,
        endTime: startTime,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.create)
      .not.toHaveBeenCalled();
  });

  // UT032
  it('UT032 - should reject a missing end time', async () => {
    await expect(
      service.createBooking(organizerId, {
        title: 'Incomplete appointment',
        type: 'PERSONAL',
        startTime,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.create)
      .not.toHaveBeenCalled();
  });

  // UT033
  it('UT033 - should allow a draft without appointment times', async () => {
    const draft = {
      ...mockBooking,
      startTime: null,
      endTime: null,
    };

    mockPrisma.booking.create.mockResolvedValue(
      draft,
    );

    const result = await service.createBooking(
      organizerId,
      {
        title: 'Future dinner',
        type: 'GROUP',
      },
    );

    expect(result.status).toBe('DRAFT');
    expect(result.startTime).toBeNull();
    expect(result.endTime).toBeNull();

    expect(mockPrisma.booking.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: 'DRAFT',
          startTime: undefined,
          endTime: undefined,
        }),
      });
  });

  // UT034
  it('UT034 - should retrieve accessible bookings', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([
      mockBooking,
    ]);

    const result = await service.findBookings(
      organizerId,
    );

    expect(result).toEqual([mockBooking]);

    expect(mockPrisma.booking.findMany)
      .toHaveBeenCalledWith({
        where: {
          OR: [
            { organizerId },
            {
              participants: {
                some: { userId: organizerId },
              },
            },
          ],
        },
        orderBy: {
          createdAt: 'desc',
        },
      });
  });

  // UT035
  it('UT035 - should retrieve a specific accessible booking', async () => {
    mockPrisma.booking.findFirst.mockResolvedValue(
      mockBooking,
    );

    const result = await service.findBooking(
      participantId,
      bookingId,
    );

    expect(result).toEqual(mockBooking);

    expect(mockPrisma.booking.findFirst)
      .toHaveBeenCalledWith({
        where: {
          id: bookingId,
          OR: [
            { organizerId: participantId },
            {
              participants: {
                some: { userId: participantId },
              },
            },
          ],
        },
      });
  });

  // UT036
  it('UT036 - should reject an inaccessible or nonexistent booking', async () => {
    mockPrisma.booking.findFirst.mockResolvedValue(
      null,
    );

    await expect(
      service.findBooking(
        participantId,
        bookingId,
      ),
    ).rejects.toThrow(NotFoundException);
  });




describe('Participant invitations', () => {
  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(mockBooking);

    mockPrisma.user.findUnique
      .mockResolvedValue(mockUser);

    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue(null);

    mockPrisma.bookingParticipant.create
      .mockResolvedValue(mockParticipant);

    mockPrisma.booking.update
      .mockResolvedValue(pendingBooking);
  });

  // UT037
  it('UT037 - should invite a required participant', async () => {
    const result = await service.inviteParticipant(
      organizerId,
      bookingId,
      participantId,
    );

    expect(result).toEqual(mockParticipant);

    expect(mockPrisma.bookingParticipant.create)
      .toHaveBeenCalledWith({
        data: {
          bookingId,
          userId: participantId,
          isRequired: true,
          status: 'INVITED',
        },
      });

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: { status: 'PENDING' },
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          bookingId,
          action: 'INVITATION_SENT',
          previousStatus: 'DRAFT',
          newStatus: 'PENDING',
        }),
      });
  });

  // UT038
  it('UT038 - should invite an optional participant', async () => {
    mockPrisma.bookingParticipant.create
      .mockResolvedValue({
        ...mockParticipant,
        isRequired: false,
      });

    const result = await service.inviteParticipant(
      organizerId,
      bookingId,
      participantId,
      false,
    );

    expect(result.isRequired).toBe(false);

    expect(mockPrisma.bookingParticipant.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          isRequired: false,
        }),
      });
  });

  // UT039
  it('UT039 - should reject self-invitation', async () => {
    await expect(
      service.inviteParticipant(
        organizerId,
        bookingId,
        organizerId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.$transaction)
      .not.toHaveBeenCalled();
  });

  // UT040
  it('UT040 - should reject duplicate invitations', async () => {
    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue(mockParticipant);

    await expect(
      service.inviteParticipant(
        organizerId,
        bookingId,
        participantId,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockPrisma.bookingParticipant.create)
      .not.toHaveBeenCalled();
  });

  // UT041
  it('UT041 - should reject unauthorized invitations', async () => {
    await expect(
      service.inviteParticipant(
        'unauthorized-user',
        bookingId,
        participantId,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.bookingParticipant.create)
      .not.toHaveBeenCalled();
  });

  // UT042
  it('UT042 - should reject inactive participants', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValue({
        ...mockUser,
        isActive: false,
      });

    await expect(
      service.inviteParticipant(
        organizerId,
        bookingId,
        participantId,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(mockPrisma.bookingParticipant.create)
      .not.toHaveBeenCalled();
  });

  // UT043
  it('UT043 - should reject invitations to personal bookings', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...mockBooking,
        type: 'PERSONAL',
      });

    await expect(
      service.inviteParticipant(
        organizerId,
        bookingId,
        participantId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.bookingParticipant.create)
      .not.toHaveBeenCalled();
  });
});

describe('Invitation responses', () => {
  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(pendingBooking);

    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue(mockParticipant);
  });

  // UT044
  it('UT044 - should accept an invitation', async () => {
    mockPrisma.bookingParticipant.update
      .mockResolvedValue({
        ...mockParticipant,
        status: 'ACCEPTED',
      });

    const result =
      await service.respondToInvitation(
        participantId,
        bookingId,
        true,
      );

    expect(result.status).toBe('ACCEPTED');

    expect(mockPrisma.bookingParticipant.update)
      .toHaveBeenCalledWith({
        where: { id: mockParticipant.id },
        data: expect.objectContaining({
          status: 'ACCEPTED',
          respondedAt: expect.any(Date),
        }),
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'PARTICIPANT_ACCEPTED',
          actorId: participantId,
        }),
      });
  });

  // UT045
  it('UT045 - should decline an invitation', async () => {
    mockPrisma.bookingParticipant.update
      .mockResolvedValue({
        ...mockParticipant,
        status: 'DECLINED',
        responseNote: 'Not available',
      });

    const result =
      await service.respondToInvitation(
        participantId,
        bookingId,
        false,
        'Not available',
      );

    expect(result.status).toBe('DECLINED');

    expect(mockPrisma.bookingParticipant.update)
      .toHaveBeenCalledWith({
        where: { id: mockParticipant.id },
        data: expect.objectContaining({
          status: 'DECLINED',
          responseNote: 'Not available',
        }),
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'PARTICIPANT_DECLINED',
        }),
      });
  });

  // UT046
  it('UT046 - should reject a repeated response', async () => {
    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue({
        ...mockParticipant,
        status: 'ACCEPTED',
      });

    await expect(
      service.respondToInvitation(
        participantId,
        bookingId,
        true,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockPrisma.bookingParticipant.update)
      .not.toHaveBeenCalled();
  });

  // UT047
  it('UT047 - should reject responses from uninvited users', async () => {
    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue(null);

    await expect(
      service.respondToInvitation(
        participantId,
        bookingId,
        true,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.bookingParticipant.update)
      .not.toHaveBeenCalled();
  });

  // UT048
  it('UT048 - should reject responses to cancelled bookings', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...pendingBooking,
        status: 'CANCELLED',
      });

    await expect(
      service.respondToInvitation(
        participantId,
        bookingId,
        true,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.bookingParticipant.update)
      .not.toHaveBeenCalled();
  });
});



describe('Participant withdrawal', () => {
  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(confirmedBooking);

    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue({
        ...mockParticipant,
        status: 'ACCEPTED',
      });

    mockPrisma.bookingParticipant.update
      .mockResolvedValue({
        ...mockParticipant,
        status: 'WITHDRAWN',
      });

    mockPrisma.calendarEvent.updateMany
      .mockResolvedValue({ count: 1 });
  });

  // UT049
  it('UT049 - should withdraw an accepted participant', async () => {
    const result =
      await service.withdrawParticipant(
        participantId,
        bookingId,
        'Personal reasons',
      );

    expect(result.status).toBe('WITHDRAWN');

    expect(mockPrisma.bookingParticipant.update)
      .toHaveBeenCalledWith({
        where: { id: mockParticipant.id },
        data: expect.objectContaining({
          status: 'WITHDRAWN',
          withdrawnAt: expect.any(Date),
          responseNote: 'Personal reasons',
        }),
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'PARTICIPANT_WITHDRAWN',
          actorId: participantId,
        }),
      });
  });

  // UT050
  it('UT050 - should cancel only the withdrawing participant calendar event', async () => {
    await service.withdrawParticipant(
      participantId,
      bookingId,
    );

    expect(mockPrisma.calendarEvent.updateMany)
      .toHaveBeenCalledWith({
        where: {
          bookingId,
          userId: participantId,
        },
        data: {
          status: 'CANCELLED',
          isBusy: false,
        },
      });

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT051
  it('UT051 - should reject withdrawal without acceptance', async () => {
    mockPrisma.bookingParticipant.findUnique
      .mockResolvedValue(mockParticipant);

    await expect(
      service.withdrawParticipant(
        participantId,
        bookingId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.bookingParticipant.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();
  });
});

describe('Booking confirmation', () => {
  const acceptedParticipant = {
    ...mockParticipant,
    status: 'ACCEPTED',
  };

  const personalBooking = {
    ...mockBooking,
    type: 'PERSONAL',
    participants: [],
  };

  const groupBooking = {
    ...pendingBooking,
    participants: [acceptedParticipant],
  };

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(groupBooking);

    mockPrisma.user.count
      .mockResolvedValue(2);

    mockPrisma.calendarEvent.findFirst
      .mockResolvedValue(null);

    mockPrisma.booking.update
      .mockResolvedValue(confirmedBooking);

    mockPrisma.calendarEvent.createMany
      .mockResolvedValue({ count: 2 });
  });

  // UT052
  it('UT052 - should confirm a personal booking', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(personalBooking);

    mockPrisma.user.count
      .mockResolvedValue(1);

    mockPrisma.calendarEvent.createMany
      .mockResolvedValue({ count: 1 });

    const result = await service.confirmBooking(
      organizerId,
      bookingId,
    );

    expect(result.status).toBe('CONFIRMED');

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: {
          status: 'CONFIRMED',
          confirmedAt: expect.any(Date),
        },
      });

    expect(mockPrisma.calendarEvent.createMany)
      .toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            userId: organizerId,
            bookingId,
            status: 'CONFIRMED',
            isBusy: true,
          }),
        ],
      });
  });


describe('Booking cancellation', () => {
  const cancelledBooking = {
    ...confirmedBooking,
    status: 'CANCELLED',
    cancellationReason: 'Change of plans',
  };

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(confirmedBooking);

    mockPrisma.booking.update
      .mockResolvedValue(cancelledBooking);

    mockPrisma.calendarEvent.updateMany
      .mockResolvedValue({ count: 2 });
  });

  // UT064
  it('UT064 - should cancel a confirmed group booking', async () => {
    const result = await service.cancelBooking(
      organizerId,
      bookingId,
      'Change of plans',
    );

    expect(result.status).toBe('CANCELLED');

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: {
          status: 'CANCELLED',
          cancellationReason: 'Change of plans',
          cancelledAt: expect.any(Date),
          proposedStartTime: null,
          proposedEndTime: null,
        },
      });
  });

  // UT065
  it('UT065 - should release associated calendar reservations', async () => {
    await service.cancelBooking(
      organizerId,
      bookingId,
    );

    expect(mockPrisma.calendarEvent.updateMany)
      .toHaveBeenCalledWith({
        where: {
          bookingId,
          status: {
            not: 'CANCELLED',
          },
        },
        data: {
          status: 'CANCELLED',
          isBusy: false,
        },
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          bookingId,
          actorId: organizerId,
          action: 'CANCELLED',
          previousStatus: 'CONFIRMED',
          newStatus: 'CANCELLED',
          metadata: {
            calendarEventsCancelled: 2,
          },
        }),
      });
  });

  // UT066
  it('UT066 - should reject unauthorized cancellation', async () => {
    await expect(
      service.cancelBooking(
        participantId,
        bookingId,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();
  });

  // UT067
  it('UT067 - should reject repeated cancellation', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(cancelledBooking);

    await expect(
      service.cancelBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT068
  it('UT068 - should reject direct external cancellation', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...confirmedBooking,
        type: 'EXTERNAL',
      });

    await expect(
      service.cancelBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'External bookings require a cancellation request',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();
  });
});

describe('External cancellation requests', () => {
  const externalBooking = {
    ...confirmedBooking,
    type: 'EXTERNAL',
    externalProviderName: 'Dental Clinic',
    externalProviderEmail: 'clinic@example.com',
  };

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(externalBooking);

    mockPrisma.booking.update
      .mockResolvedValue({
        ...externalBooking,
        status: 'CANCELLATION_PENDING',
      });
  });

  // UT069
  it('UT069 - should request external cancellation', async () => {
    const result = await service.requestCancellation(
      organizerId,
      bookingId,
      'Unable to attend',
    );

    expect(result.status)
      .toBe('CANCELLATION_PENDING');

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: {
          status: 'CANCELLATION_PENDING',
          cancellationReason: 'Unable to attend',
        },
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'CANCELLATION_REQUESTED',
          previousStatus: 'CONFIRMED',
          newStatus: 'CANCELLATION_PENDING',
        }),
      });
  });

  // UT070
  it('UT070 - should preserve calendar reservations while cancellation is pending', async () => {
    await service.requestCancellation(
      organizerId,
      bookingId,
    );

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();
  });

  // UT071
  it('UT071 - should reject external cancellation requests for internal bookings', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(confirmedBooking);

    await expect(
      service.requestCancellation(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'Use cancelBooking for internal bookings',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });
});

describe('Rescheduling requests', () => {
  const proposedStartTime =
    new Date('2099-06-17T14:00:00Z');

  const proposedEndTime =
    new Date('2099-06-17T16:00:00Z');

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(confirmedBooking);

    mockPrisma.booking.update
      .mockResolvedValue({
        ...confirmedBooking,
        status: 'RESCHEDULING',
        proposedStartTime,
        proposedEndTime,
      });
  });

  // UT072
  it('UT072 - should request rescheduling and preserve original appointment', async () => {
    const result = await service.requestRescheduling(
      organizerId,
      bookingId,
      proposedStartTime,
      proposedEndTime,
    );

    expect(result.status).toBe('RESCHEDULING');

    expect(result.startTime).toEqual(startTime);
    expect(result.endTime).toEqual(endTime);

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: {
          status: 'RESCHEDULING',
          proposedStartTime,
          proposedEndTime,
        },
      });

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'RESCHEDULING_REQUESTED',
          previousStatus: 'CONFIRMED',
          newStatus: 'RESCHEDULING',
        }),
      });
  });

  // UT073
  it('UT073 - should reject an invalid proposed time range', async () => {
    await expect(
      service.requestRescheduling(
        organizerId,
        bookingId,
        proposedEndTime,
        proposedStartTime,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.$transaction)
      .not.toHaveBeenCalled();
  });

  // UT074
  it('UT074 - should reject unchanged appointment times', async () => {
    await expect(
      service.requestRescheduling(
        organizerId,
        bookingId,
        startTime,
        endTime,
      ),
    ).rejects.toThrow(
      'Proposed times are unchanged',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });
});

describe('Rescheduling confirmation', () => {
  const proposedStartTime =
    new Date('2099-06-17T14:00:00Z');

  const proposedEndTime =
    new Date('2099-06-17T16:00:00Z');

  const reschedulingBooking = {
    ...confirmedBooking,
    type: 'PERSONAL',
    status: 'RESCHEDULING',
    proposedStartTime,
    proposedEndTime,
  };

  const rescheduledBooking = {
    ...reschedulingBooking,
    status: 'CONFIRMED',
    startTime: proposedStartTime,
    endTime: proposedEndTime,
    proposedStartTime: null,
    proposedEndTime: null,
  };

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(reschedulingBooking);

    mockPrisma.calendarEvent.findMany
      .mockResolvedValue([
        {
          id: 'calendar-event-1',
          bookingId,
          userId: organizerId,
          status: 'CONFIRMED',
          startTime,
          endTime,
        },
      ]);

    mockPrisma.user.count
      .mockResolvedValue(1);

    mockPrisma.calendarEvent.findFirst
      .mockResolvedValue(null);

    mockPrisma.booking.update
      .mockResolvedValue(rescheduledBooking);

    mockPrisma.calendarEvent.updateMany
      .mockResolvedValue({ count: 1 });
  });

  // UT075
  it('UT075 - should confirm personal rescheduling and update calendar events', async () => {
    const result = await service.confirmRescheduling(
      organizerId,
      bookingId,
    );

    expect(result.status).toBe('CONFIRMED');

    expect(result.startTime)
      .toEqual(proposedStartTime);

    expect(result.endTime)
      .toEqual(proposedEndTime);

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: {
          status: 'CONFIRMED',
          startTime: proposedStartTime,
          endTime: proposedEndTime,
          proposedStartTime: null,
          proposedEndTime: null,
        },
      });

    expect(mockPrisma.calendarEvent.updateMany)
      .toHaveBeenCalledWith({
        where: {
          bookingId,
          status: 'CONFIRMED',
        },
        data: {
          startTime: proposedStartTime,
          endTime: proposedEndTime,
        },
      });

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'RESCHEDULED',
          previousStatus: 'RESCHEDULING',
          newStatus: 'CONFIRMED',
          metadata: expect.objectContaining({
            calendarEventsUpdated: 1,
            previousStartTime: startTime.toISOString(),
            newStartTime:
              proposedStartTime.toISOString(),
          }),
        }),
      });
  });

  // UT076
  it('UT076 - should reject rescheduling when a calendar conflict exists', async () => {
    mockPrisma.calendarEvent.findFirst
      .mockResolvedValue({
        id: 'conflicting-event',
        userId: organizerId,
        startTime: proposedStartTime,
        endTime: proposedEndTime,
        status: 'CONFIRMED',
        isBusy: true,
      });

    await expect(
      service.confirmRescheduling(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockPrisma.calendarEvent.findFirst)
      .toHaveBeenCalledWith({
        where: {
          userId: {
            in: [organizerId],
          },
          OR: [
            { bookingId: null },
            {
              bookingId: {
                not: bookingId,
              },
            },
          ],
          isBusy: true,
          status: {
            in: ['CONFIRMED', 'TENTATIVE'],
          },
          startTime: {
            lt: proposedEndTime,
          },
          endTime: {
            gt: proposedStartTime,
          },
        },
      });

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.updateMany)
      .not.toHaveBeenCalled();
  });

  // UT077
  it('UT077 - should reject group rescheduling without renewed consent', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...reschedulingBooking,
        type: 'GROUP',
      });

    await expect(
      service.confirmRescheduling(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'Group rescheduling requires renewed participant consent',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT078
  it('UT078 - should reject external rescheduling without provider confirmation', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...reschedulingBooking,
        type: 'EXTERNAL',
      });

    await expect(
      service.confirmRescheduling(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'External rescheduling requires provider confirmation',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });
});









  // UT053
  it('UT053 - should confirm a group booking', async () => {
    const result = await service.confirmBooking(
      organizerId,
      bookingId,
    );

    expect(result.status).toBe('CONFIRMED');

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledWith({
        where: { id: bookingId },
        data: expect.objectContaining({
          status: 'CONFIRMED',
        }),
      });
  });

  // UT054
  it('UT054 - should create calendar events for all accepted users', async () => {
    await service.confirmBooking(
      organizerId,
      bookingId,
    );

    expect(mockPrisma.calendarEvent.createMany)
      .toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            userId: organizerId,
            bookingId,
            startTime,
            endTime,
            status: 'CONFIRMED',
            isBusy: true,
          }),
          expect.objectContaining({
            userId: participantId,
            bookingId,
            startTime,
            endTime,
            status: 'CONFIRMED',
            isBusy: true,
          }),
        ],
      });
  });

  // UT055
  it('UT055 - should reject a group booking without accepted participants', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...groupBooking,
        participants: [mockParticipant],
      });

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.createMany)
      .not.toHaveBeenCalled();
  });

  // UT056
  it('UT056 - should reject confirmation when a required participant has declined', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...groupBooking,
        participants: [
          acceptedParticipant,
          {
            ...mockParticipant,
            id: 'participant-2',
            userId: 'user-2',
            status: 'DECLINED',
            isRequired: true,
          },
        ],
      });

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'All required participants must accept',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT057
  it('UT057 - should allow confirmation when an optional participant declines', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...groupBooking,
        participants: [
          acceptedParticipant,
          {
            ...mockParticipant,
            id: 'participant-2',
            userId: 'user-2',
            status: 'DECLINED',
            isRequired: false,
          },
        ],
      });

    const result = await service.confirmBooking(
      organizerId,
      bookingId,
    );

    expect(result.status).toBe('CONFIRMED');

    expect(mockPrisma.calendarEvent.createMany)
      .toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            userId: organizerId,
          }),
          expect.objectContaining({
            userId: participantId,
          }),
        ],
      });
  });

  // UT058
  it('UT058 - should reject confirmation by an unauthorized user', async () => {
    await expect(
      service.confirmBooking(
        participantId,
        bookingId,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT059
  it('UT059 - should reject confirmation of a cancelled booking', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...groupBooking,
        status: 'CANCELLED',
      });

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT060
  it('UT060 - should reject direct confirmation of an external booking', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...personalBooking,
        type: 'EXTERNAL',
      });

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'External bookings require provider confirmation',
    );

    expect(mockPrisma.calendarEvent.createMany)
      .not.toHaveBeenCalled();
  });

  // UT061
  it('UT061 - should reject confirmation when a calendar conflict exists', async () => {
    mockPrisma.calendarEvent.findFirst
      .mockResolvedValue({
        id: 'conflicting-event',
        userId: participantId,
        startTime,
        endTime,
        status: 'CONFIRMED',
        isBusy: true,
      });

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockPrisma.calendarEvent.findFirst)
      .toHaveBeenCalledWith({
        where: {
          userId: {
            in: [organizerId, participantId],
          },
          isBusy: true,
          status: {
            in: ['CONFIRMED', 'TENTATIVE'],
          },
          startTime: {
            lt: endTime,
          },
          endTime: {
            gt: startTime,
          },
        },
      });

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();

    expect(mockPrisma.calendarEvent.createMany)
      .not.toHaveBeenCalled();
  });

  // UT062
  it('UT062 - should reject confirmation when a user is inactive', async () => {
    mockPrisma.user.count
      .mockResolvedValue(1);

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(
      'One or more users are inactive',
    );

    expect(mockPrisma.booking.update)
      .not.toHaveBeenCalled();
  });

  // UT063
  it('UT063 - should record confirmation history in a serializable transaction', async () => {
    await service.confirmBooking(
      organizerId,
      bookingId,
    );

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledWith({
        data: expect.objectContaining({
          bookingId,
          actorId: organizerId,
          actorType: 'USER',
          action: 'CONFIRMED',
          previousStatus: 'PENDING',
          newStatus: 'CONFIRMED',
          metadata: {
            calendarEventsCreated: 2,
            acceptedParticipantCount: 1,
          },
        }),
      });

    expect(mockPrisma.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        {
          isolationLevel: 'Serializable',
          maxWait: 5000,
          timeout: 15000,
        },
      );
  });
});
describe('Booking history', () => {
  const mockHistory = [
    {
      id: 'history-1',
      bookingId,
      actorId: organizerId,
      actorType: 'USER',
      action: 'CREATED',
      previousStatus: null,
      newStatus: 'DRAFT',
      createdAt: new Date('2099-06-01T09:00:00Z'),
      actor: {
        id: organizerId,
        firstName: 'Test',
        lastName: 'Organizer',
      },
    },
    {
      id: 'history-2',
      bookingId,
      actorId: organizerId,
      actorType: 'USER',
      action: 'CONFIRMED',
      previousStatus: 'DRAFT',
      newStatus: 'CONFIRMED',
      createdAt: new Date('2099-06-01T09:05:00Z'),
      actor: {
        id: organizerId,
        firstName: 'Test',
        lastName: 'Organizer',
      },
    },
  ];

  beforeEach(() => {
    mockPrisma.booking.findUnique
      .mockResolvedValue({
        id: bookingId,
        organizerId,
      });

    mockPrisma.bookingHistory.findMany
      .mockResolvedValue(mockHistory);
  });

  // UT079
  it('UT079 - should retrieve booking history for the organizer', async () => {
    const result = await service.findBookingHistory(
      organizerId,
      bookingId,
    );

    expect(result).toEqual(mockHistory);
    expect(result).toHaveLength(2);

    expect(mockPrisma.booking.findUnique)
      .toHaveBeenCalledWith({
        where: {
          id: bookingId,
        },
        select: {
          id: true,
          organizerId: true,
        },
      });
  });

  // UT080
  it('UT080 - should reject unauthorized history access', async () => {
    await expect(
      service.findBookingHistory(
        participantId,
        bookingId,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.bookingHistory.findMany)
      .not.toHaveBeenCalled();
  });

  // UT081
  it('UT081 - should reject history retrieval for a nonexistent booking', async () => {
    mockPrisma.booking.findUnique
      .mockResolvedValue(null);

    await expect(
      service.findBookingHistory(
        organizerId,
        bookingId,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(mockPrisma.bookingHistory.findMany)
      .not.toHaveBeenCalled();
  });

  // UT082
  it('UT082 - should request ordered history with limited actor information', async () => {
    await service.findBookingHistory(
      organizerId,
      bookingId,
    );

    expect(mockPrisma.bookingHistory.findMany)
      .toHaveBeenCalledWith({
        where: {
          bookingId,
        },
        orderBy: [
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
        include: {
          actor: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

    expect(mockPrisma.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        {
          isolationLevel: 'RepeatableRead',
        },
      );
  });

  // UT083
  it('UT083 - should support system history without a user actor', async () => {
    const systemHistory = {
      id: 'history-system',
      bookingId,
      actorId: null,
      actorType: 'SYSTEM',
      action: 'COMPLETED',
      previousStatus: 'CONFIRMED',
      newStatus: 'COMPLETED',
      actor: null,
      createdAt: new Date('2099-06-16T09:00:00Z'),
    };

    mockPrisma.bookingHistory.findMany
      .mockResolvedValue([
        ...mockHistory,
        systemHistory,
      ]);

    const result = await service.findBookingHistory(
      organizerId,
      bookingId,
    );

    expect(result).toHaveLength(3);

    expect(result[2]).toEqual(
      expect.objectContaining({
        actorId: null,
        actorType: 'SYSTEM',
        actor: null,
        action: 'COMPLETED',
      }),
    );
  });
});


describe('Transaction error handling', () => {
  // UT084
  it('UT084 - should propagate booking creation database errors', async () => {
    const databaseError = new Error(
      'Database connection failed',
    );

    mockPrisma.booking.create
      .mockRejectedValue(databaseError);

    await expect(
      service.createBooking(
        organizerId,
        {
          title: 'Dinner with friends',
          type: 'GROUP',
          startTime,
          endTime,
        },
      ),
    ).rejects.toBe(databaseError);

    expect(mockPrisma.bookingHistory.create)
      .not.toHaveBeenCalled();
  });

  // UT085
  it('UT085 - should propagate booking history creation errors', async () => {
    const historyError = new Error(
      'Booking history creation failed',
    );

    mockPrisma.booking.create
      .mockResolvedValue(mockBooking);

    mockPrisma.bookingHistory.create
      .mockRejectedValue(historyError);

    await expect(
      service.createBooking(
        organizerId,
        {
          title: 'Dinner with friends',
          type: 'GROUP',
          startTime,
          endTime,
        },
      ),
    ).rejects.toBe(historyError);

    expect(mockPrisma.booking.create)
      .toHaveBeenCalledTimes(1);

    expect(mockPrisma.bookingHistory.create)
      .toHaveBeenCalledTimes(1);

    expect(mockPrisma.$transaction)
      .toHaveBeenCalledTimes(1);
  });

  // UT086
  it('UT086 - should propagate calendar synchronization errors', async () => {
    const calendarError = new Error(
      'Calendar synchronization failed',
    );

    mockPrisma.booking.findUnique
      .mockResolvedValue({
        ...mockBooking,
        type: 'PERSONAL',
        participants: [],
      });

    mockPrisma.user.count
      .mockResolvedValue(1);

    mockPrisma.calendarEvent.findFirst
      .mockResolvedValue(null);

    mockPrisma.booking.update
      .mockResolvedValue({
        ...confirmedBooking,
        type: 'PERSONAL',
      });

    mockPrisma.calendarEvent.createMany
      .mockRejectedValue(calendarError);

    await expect(
      service.confirmBooking(
        organizerId,
        bookingId,
      ),
    ).rejects.toBe(calendarError);

    expect(mockPrisma.booking.update)
      .toHaveBeenCalledTimes(1);

    expect(mockPrisma.calendarEvent.createMany)
      .toHaveBeenCalledTimes(1);

    expect(mockPrisma.bookingHistory.create)
      .not.toHaveBeenCalled();

    expect(mockPrisma.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        {
          isolationLevel: 'Serializable',
          maxWait: 5000,
          timeout: 15000,
        },
      );
  });
});


  describe('Recurring booking availability', () => {
    const monday = new Date('2099-06-15T17:00:00Z');
    const mondayEnd = new Date('2099-06-15T19:00:00Z');
    const recurringPeriod = {
      userId: organizerId, title: 'Private recurring commitment',
      dayOfWeek: 'MONDAY', startMinute: 0, endMinute: 1440,
      timezone: 'UTC', isActive: true,
    };
    const personal = {
      ...mockBooking, type: 'PERSONAL', status: 'DRAFT',
      startTime: monday, endTime: mondayEnd, participants: [],
    };
    const confirm = () => service.confirmBooking(organizerId, bookingId);
    const reschedule = () => service.confirmRescheduling(organizerId, bookingId);
    const prepareRescheduling = () => mockPrisma.booking.findUnique.mockResolvedValue({
      ...personal, status: 'RESCHEDULING',
      proposedStartTime: monday, proposedEndTime: mondayEnd,
    });
    const noWrites = () => {
      expect(mockPrisma.booking.update).not.toHaveBeenCalled();
      expect(mockPrisma.calendarEvent.createMany).not.toHaveBeenCalled();
      expect(mockPrisma.calendarEvent.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.bookingHistory.create).not.toHaveBeenCalled();
    };
    beforeEach(() => {
      mockPrisma.booking.findUnique.mockResolvedValue(personal);
      mockPrisma.user.count.mockResolvedValue(1);
      mockPrisma.calendarEvent.findFirst.mockResolvedValue(null);
      mockPrisma.calendarEvent.findMany.mockResolvedValue([{ userId: organizerId }]);
      mockPrisma.booking.update.mockResolvedValue({ ...personal, status: 'CONFIRMED' });
      mockPrisma.calendarEvent.createMany.mockResolvedValue({ count: 1 });
      mockPrisma.calendarEvent.updateMany.mockResolvedValue({ count: 1 });
    });
    it('UT-382: rejects a personal booking during a recurring commitment', async () => {
      mockPrisma.busyPeriod.findMany.mockResolvedValue([recurringPeriod]);
      await expect(confirm()).rejects.toThrow(ConflictException);
      noWrites();
    });
    it('UT-383: allows bookings outside recurring commitments', async () => {
      mockPrisma.busyPeriod.findMany.mockResolvedValue([{ ...recurringPeriod, startMinute: 480, endMinute: 600 }]);
      expect((await confirm()).status).toBe('CONFIRMED');
    });
    it('UT-384: checks recurring commitments of accepted participants', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({ ...personal, type: 'GROUP', status: 'PENDING', participants: [{ ...mockParticipant, status: 'ACCEPTED' }] });
      mockPrisma.user.count.mockResolvedValue(2);
      mockPrisma.busyPeriod.findMany.mockResolvedValue([{ ...recurringPeriod, userId: participantId }]);
      await expect(confirm()).rejects.toThrow(ConflictException);
      expect(mockPrisma.busyPeriod.findMany).toHaveBeenCalledWith({ where: { userId: { in: [organizerId, participantId] }, isActive: true } });
      noWrites();
    });
    it('UT-385: excludes declined optional participants', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({ ...personal, type: 'GROUP', status: 'PENDING', participants: [{ ...mockParticipant, status: 'ACCEPTED' }, { ...mockParticipant, userId: '55555555-5555-4555-8555-555555555555', status: 'DECLINED', isRequired: false }] });
      mockPrisma.user.count.mockResolvedValue(2);
      await confirm();
      expect(mockPrisma.busyPeriod.findMany).toHaveBeenCalledWith({ where: { userId: { in: [organizerId, participantId] }, isActive: true } });
    });
    it('UT-386: permits adjacent appointments', async () => {
      mockPrisma.busyPeriod.findMany.mockResolvedValue([{ ...recurringPeriod, startMinute: 480, endMinute: 1020 }]);
      expect((await confirm()).status).toBe('CONFIRMED');
    });
    it('UT-387: rejects bookings longer than 31 days', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({ ...personal, endTime: new Date('2099-08-15T19:00:00Z') });
      await expect(confirm()).rejects.toThrow(BadRequestException);
      noWrites();
    });
    it('UT-388: rejects rescheduling into a recurring commitment', async () => {
      prepareRescheduling();
      mockPrisma.busyPeriod.findMany.mockResolvedValue([recurringPeriod]);
      await expect(reschedule()).rejects.toThrow(ConflictException);
      noWrites();
    });
    it('UT-389: allows rescheduling outside recurring commitments', async () => {
      prepareRescheduling();
      mockPrisma.busyPeriod.findMany.mockResolvedValue([{ ...recurringPeriod, dayOfWeek: 'TUESDAY' }]);
      expect((await reschedule()).status).toBe('CONFIRMED');
      expect(mockPrisma.calendarEvent.updateMany).toHaveBeenCalledWith({ where: { bookingId, status: 'CONFIRMED' }, data: { startTime: monday, endTime: mondayEnd } });
    });
    it('UT-390: propagates recurring availability database errors without confirming', async () => {
      const error = new Error('Database unavailable');
      mockPrisma.busyPeriod.findMany.mockRejectedValue(error);
      await expect(confirm()).rejects.toBe(error);
      noWrites();
    });
    it('UT-391: does not disclose private recurring commitment details', async () => {
      mockPrisma.busyPeriod.findMany.mockResolvedValue([recurringPeriod]);
      await expect(confirm()).rejects.toMatchObject({ message: 'One or more participants are unavailable' });
    });
    it('UT-392: retries confirmation after a serialization conflict', async () => {
      mockPrisma.$transaction.mockRejectedValueOnce({ code: 'P2034' });
      expect((await confirm()).status).toBe('CONFIRMED');
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
      expect(mockPrisma.booking.update).toHaveBeenCalledTimes(1);
    });
    it('UT-393: returns a controlled conflict after three failed attempts', async () => {
      mockPrisma.$transaction.mockRejectedValue({ code: 'P2034' });
      await expect(confirm()).rejects.toMatchObject({ message: 'Scheduling conflict. Please try again.' });
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(3);
      noWrites();
    });
    it('UT-394: does not retry unrelated database errors', async () => {
      const error = new Error('Database unavailable');
      mockPrisma.$transaction.mockRejectedValue(error);
      await expect(confirm()).rejects.toBe(error);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      noWrites();
    });
    it('UT-395: retries rescheduling after two serialization conflicts', async () => {
      prepareRescheduling();
      mockPrisma.$transaction.mockRejectedValueOnce({ code: 'P2034' }).mockRejectedValueOnce({ code: 'P2034' });
      expect((await reschedule()).status).toBe('CONFIRMED');
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(3);
      expect(mockPrisma.calendarEvent.updateMany).toHaveBeenCalledTimes(1);
    });
    it('UT-396: rechecks availability after a serialization conflict', async () => {
      mockPrisma.busyPeriod.findMany.mockRejectedValueOnce({ code: 'P2034' }).mockResolvedValueOnce([recurringPeriod]);
      await expect(confirm()).rejects.toThrow(ConflictException);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
      expect(mockPrisma.busyPeriod.findMany).toHaveBeenCalledTimes(2);
      noWrites();
    });
    it('UT-397: returns a controlled conflict when rescheduling retries are exhausted', async () => {
      prepareRescheduling();
      mockPrisma.$transaction.mockRejectedValue({ code: 'P2034' });
      await expect(reschedule()).rejects.toBeInstanceOf(ConflictException);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(3);
      noWrites();
    });
  });
});
