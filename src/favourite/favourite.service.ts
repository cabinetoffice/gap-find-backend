import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../user/user.entity';
import { UserService } from '../user/user.service';
import { CreateFavouriteDto } from './favourite.dto';
import { Favourite } from './favourite.entity';

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class FavouriteService {
    constructor(
        @InjectRepository(Favourite)
        private favouriteRepository: Repository<Favourite>,
        private userService: UserService,
    ) {}

    async create(dto: CreateFavouriteDto): Promise<Favourite> {
        const { sub, emailAddress, contentfulGrantId } = dto ?? {};
        if (!sub || !emailAddress || !contentfulGrantId) {
            throw new BadRequestException(
                'sub, emailAddress and contentfulGrantId are required',
            );
        }

        const user = await this.findOrCreateUser(sub, emailAddress);

        const existing = await this.findOne(user.id, contentfulGrantId);
        if (existing) return existing;

        const favourite = new Favourite();
        favourite.userId = user.id;
        favourite.contentfulGrantId = contentfulGrantId;

        try {
            return await this.favouriteRepository.save(favourite);
        } catch (error) {
            // Another request added the same favourite at the same time
            if (error?.code === UNIQUE_VIOLATION) {
                return this.findOne(user.id, contentfulGrantId);
            }
            throw error;
        }
    }

    async findAllByUser(subOrEmailAddress: string): Promise<Favourite[]> {
        const user = await this.findUser(subOrEmailAddress, subOrEmailAddress);
        if (!user) return [];

        return this.favouriteRepository.find({
            where: { userId: user.id },
            order: { createdAt: 'DESC' },
        });
    }

    /**
     * Removes a grant from a user's favourites. Removing one that is not
     * there (or for a user who does not exist) does nothing, so a repeated
     * request is safe.
     */
    async remove(
        subOrEmailAddress: string,
        contentfulGrantId: string,
    ): Promise<void> {
        if (!subOrEmailAddress || !contentfulGrantId) {
            throw new BadRequestException(
                'sub and contentfulGrantId are required',
            );
        }

        const user = await this.findUser(subOrEmailAddress, subOrEmailAddress);
        if (!user) return;

        await this.favouriteRepository.delete({
            userId: user.id,
            contentfulGrantId,
        });
    }

    private async findOrCreateUser(
        sub: string,
        emailAddress: string,
    ): Promise<User> {
        const existing = await this.findUser(sub, emailAddress);
        if (existing) return existing;

        try {
            return await this.userService.create(emailAddress, sub);
        } catch (error) {
            // Another request (such as a double click on a user's first
            // save) created the same user at the same time
            if (error?.code === UNIQUE_VIOLATION) {
                const user = await this.findUser(sub, emailAddress);
                if (user) return user;
            }
            throw error;
        }
    }

    private async findUser(
        sub: string,
        emailAddress: string,
    ): Promise<User | null> {
        return (
            (await this.userService.findBySub(sub)) ??
            (await this.userService.findByEmail(emailAddress))
        );
    }

    private findOne(userId: number, contentfulGrantId: string) {
        return this.favouriteRepository.findOne({
            where: { userId, contentfulGrantId },
        });
    }
}
