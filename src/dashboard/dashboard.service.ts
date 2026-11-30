import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Property } from '../properties/schemas/property.schema.js';
import { toFrontendStatus } from '../properties/property.serializer.js';
import { User } from '../users/schemas/user.schema.js';

interface StatusGroup {
  _id: {
    status?: string;
    verificationStatus?: string;
    hiddenByVerificationRejection?: boolean;
    hiddenByReport?: boolean;
  };
  count: number;
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(Property.name) private propertyModel: Model<Property>,
    @InjectModel(User.name) private userModel: Model<User>,
  ) {}

  /** Counts of the caller's listings grouped by frontend status. */
  async ownerStats(userId: string) {
    const groups = await this.propertyModel.aggregate<StatusGroup>([
      {
        $match: {
          owner: new Types.ObjectId(userId),
          deletedAt: null,
        },
      },
      {
        $group: {
          _id: {
            status: '$status',
            verificationStatus: '$verificationStatus',
            hiddenByVerificationRejection: '$hiddenByVerificationRejection',
            hiddenByReport: '$hiddenByReport',
          },
          count: { $sum: 1 },
        },
      },
    ]);
    return this.fold(groups);
  }

  /** Platform-wide stats for the admin dashboard. */
  async adminStats() {
    const [groups, owners, verified] = await Promise.all([
      this.propertyModel.aggregate<StatusGroup>([
        { $match: { deletedAt: null } },
        {
          $group: {
            _id: {
              status: '$status',
              verificationStatus: '$verificationStatus',
              hiddenByVerificationRejection: '$hiddenByVerificationRejection',
              hiddenByReport: '$hiddenByReport',
            },
            count: { $sum: 1 },
          },
        },
      ]),
      this.propertyModel.distinct('owner', { deletedAt: null }),
      this.propertyModel.countDocuments({
        deletedAt: null,
        verificationStatus: 'approved',
      }),
    ]);

    const folded = this.fold(groups);
    return {
      totalProperties: Object.values(folded).reduce((a, b) => a + b, 0),
      active: folded.active ?? 0,
      pending: folded.pending ?? 0,
      rejected: folded.rejected ?? 0,
      expired: folded.expired ?? 0,
      unavailable: folded.unavailable ?? 0,
      verified,
      owners: owners.length,
    };
  }

  private fold(groups: StatusGroup[]) {
    const counts: Record<string, number> = {};
    for (const group of groups) {
      const status = toFrontendStatus(group._id);
      counts[status] = (counts[status] ?? 0) + group.count;
    }
    counts.total = groups.reduce((sum, group) => sum + group.count, 0);
    return counts;
  }
}
