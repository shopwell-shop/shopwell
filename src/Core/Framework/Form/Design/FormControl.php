<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Log\Package;

/**
 * A field blueprint offered by the form designer's palette.
 */
#[Package('framework')]
class FormControl
{
    /**
     * @param array<string, mixed> $schema
     */
    public function __construct(
        public readonly string $kind,
        public readonly string $labelSnippet,
        public readonly string $icon,
        public readonly array $schema,
        public readonly ?string $previewComponent = null,
        public readonly ?string $settingsComponent = null,
        public readonly ?string $illustration = null,
        public readonly string $groupSnippet = 'sw-form-design.groups.input',
        public readonly ?string $visibilityOptionsSetting = null,
    ) {
    }

    /**
     * Props supplied to the registered designer settings component.
     *
     * @return array<string, mixed>
     */
    public function getSettingsProps(): array
    {
        return [];
    }

    /**
     * Validate designer settings and return the JSON Schema keywords they contribute.
     *
     * @param array<string, mixed> $settings
     *
     * @return array<string, mixed>
     */
    public function getConstraints(array $settings): array
    {
        return [];
    }
}
