import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { hashPassword } from '../../common/utils/password.util.js';

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, select: false })
  password: string;

  @Prop({ enum: ['seeker', 'owner', 'admin'], default: 'seeker' })
  role: string;

  @Prop({ enum: ['active', 'suspended'], default: 'active' })
  status: string;

  @Prop()
  deletedAt?: Date;

  // Set only by the admin bootstrap CLI. The unique partial index below is
  // the hard guarantee that at most one bootstrap admin can ever exist —
  // it holds even if the bootstrap lock is lost to a stalled process.
  @Prop({ select: false })
  bootstrapped?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);

UserSchema.pre('save', async function () {
  if (this.isModified('password') && this.password) {
    this.password = await hashPassword(this.password);
  }
});

// At most one non-deleted bootstrap admin. `deletedAt: null` matches docs
// where the field is missing, so soft-deleted admins stop blocking a future
// re-bootstrap while active ones always collide.
UserSchema.index(
  { bootstrapped: 1 },
  {
    name: 'unique_bootstrap_admin',
    unique: true,
    partialFilterExpression: { bootstrapped: 'first-admin', deletedAt: null },
  },
);
