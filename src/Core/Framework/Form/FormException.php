<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\HttpException;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\HttpFoundation\Response;

#[Package('framework')]
class FormException extends HttpException
{
    public const INVALID_RELEASE = 'FORM__INVALID_RELEASE';
    public const DUPLICATE_RELEASE = 'FORM__DUPLICATE_RELEASE';
    public const RELEASE_NOT_FOUND = 'FORM__RELEASE_NOT_FOUND';

    public const INVALID_COLUMN_PRODUCT = 'FORM__INVALID_COLUMN_PRODUCT';
    public const INVALID_DESIGN = 'FORM__INVALID_DESIGN';
    public const REVISION_CONFLICT = 'FORM__REVISION_CONFLICT';

    public static function invalidColumnProduct(string $column): self
    {
        return new self(Response::HTTP_UNPROCESSABLE_ENTITY, self::INVALID_COLUMN_PRODUCT, 'The product in column "{{ column }}" cannot be represented by this numeric field.', ['column' => $column]);
    }

    public static function invalidDesign(string $reason): self
    {
        return new self(Response::HTTP_UNPROCESSABLE_ENTITY, self::INVALID_DESIGN, '{{ reason }}', ['reason' => $reason]);
    }

    public static function revisionConflict(): self
    {
        return new self(Response::HTTP_CONFLICT, self::REVISION_CONFLICT, 'The form draft changed. Reopen it before continuing.');
    }

    public static function invalidRelease(?\Throwable $previous = null): self
    {
        return new self(Response::HTTP_UNPROCESSABLE_ENTITY, self::INVALID_RELEASE, 'A form release must declare an object schema with a nonempty $id.', [], $previous);
    }

    public static function duplicateRelease(string $id): self
    {
        return new self(Response::HTTP_CONFLICT, self::DUPLICATE_RELEASE, 'Form release "{{ id }}" was registered twice.', ['id' => $id]);
    }

    public static function releaseNotFound(string $id): self
    {
        return new self(Response::HTTP_NOT_FOUND, self::RELEASE_NOT_FOUND, 'Form release "{{ id }}" was not found.', ['id' => $id]);
    }
}
