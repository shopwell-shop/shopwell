<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @phpstan-type Field array{key: string, kind: string, label: string, required: bool, width?: int|float, stacked?: bool, visibleWhen?: array{source: string, equals: bool|string}, settings?: array<string, mixed>}
 * @phpstan-type Template array{id: string, name: string, snippet: ?string, rows: list<list<Field>>, sections?: list<array{id: string, title: string, rowCount: int}>}
 */
#[Package('framework')]
class FormDesignCatalog
{
    /**
     * @var array<string, \stdClass>
     */
    private array $controls = [];

    /**
     * @var array<string, array{snippet: string, icon: string, illustration: ?string, groupSnippet: string}>
     */
    private array $palette = [];

    /**
     * @var array<string, FormControl>
     */
    private array $blueprints = [];

    /**
     * @var list<Template>
     */
    private array $templates = [];

    /**
     * @param iterable<PublishedForm> $templates
     * @param iterable<FormControl> $controls
     */
    public function __construct(iterable $templates, iterable $controls)
    {
        foreach ($controls as $control) {
            if (isset($this->controls[$control->kind])) {
                throw FormException::invalidDesign('Duplicate control: ' . $control->kind);
            }
            $this->blueprints[$control->kind] = $control;
            $this->controls[$control->kind] = (object) [...$control->schema, 'x-shopwell-control' => $control->kind];
            $this->palette[$control->kind] = [
                'snippet' => $control->labelSnippet,
                'icon' => $control->icon,
                'illustration' => $control->illustration,
                'groupSnippet' => $control->groupSnippet,
            ];
        }

        foreach ($templates as $label => $template) {
            $schema = json_decode($template->schema, flags: \JSON_THROW_ON_ERROR);
            if (!$schema instanceof \stdClass || !($schema->properties ?? null) instanceof \stdClass || !\is_array($schema->{'x-shopwell-layout'} ?? null)) {
                throw FormException::invalidDesign('A template needs properties and a row layout: ' . $template->id);
            }
            $stacked = array_flip($schema->{'x-shopwell-stacked-fields'} ?? []);
            $widths = $schema->{'x-shopwell-column-widths'} ?? null;
            $visibility = array_column($schema->{'x-shopwell-visibility'} ?? [], null, 'field');
            $rows = [];
            foreach ($schema->{'x-shopwell-layout'} as $keys) {
                $row = [];
                foreach ($keys as $key) {
                    $property = $schema->properties->{$key} ?? null;
                    if (!$property instanceof \stdClass || !\is_string($property->title ?? null)) {
                        throw FormException::invalidDesign('Missing template field: ' . $key);
                    }
                    $kind = $template->id . '#' . $key;
                    $item = ['key' => $key, 'kind' => $kind, 'label' => $property->title, 'required' => \in_array($key, $schema->required ?? [], true)];
                    if ($widths instanceof \stdClass && isset($widths->{$key})) {
                        $item['width'] = $widths->{$key};
                    }
                    if (isset($stacked[$key])) {
                        $item['stacked'] = true;
                    }
                    $rule = $visibility[$key] ?? null;
                    if ($rule instanceof \stdClass) {
                        $item['visibleWhen'] = ['source' => $rule->source, 'equals' => $rule->equals];
                        $item['required'] = $rule->required;
                    }
                    if (isset($property->{'x-shopwell-settings'})) {
                        $item['settings'] = json_decode(json_encode($property->{'x-shopwell-settings'}, \JSON_THROW_ON_ERROR), true, flags: \JSON_THROW_ON_ERROR);
                    }
                    $blueprint = $this->blueprints[$property->{'x-shopwell-control'} ?? ''] ?? null;
                    if ($blueprint !== null) {
                        // Rebuild configurable keywords when the copied field is edited.
                        foreach ($blueprint->getConstraints($item['settings'] ?? []) as $keyword => $value) {
                            unset($property->{$keyword});
                        }
                        $property = (object) [...$blueprint->schema, ...(array) $property];
                    }
                    $this->controls[$kind] = $property;
                    $row[] = $item;
                }
                $rows[] = $row;
            }
            $sections = FormDesignSections::normalize($schema->{'x-shopwell-sections'} ?? [], \count($rows));
            $this->templates[] = [
                'id' => $template->id,
                'name' => $schema->title,
                'snippet' => \is_string($label) ? $label : null,
                'rows' => $rows,
                ...($sections !== [] ? ['sections' => $sections] : []),
            ];
        }
    }

    /**
     * @return list<Template>
     */
    public function templates(): array
    {
        return $this->templates;
    }

    /**
     * @return array<string, array{snippet: string, icon: string, illustration: ?string, groupSnippet: string}>
     */
    public function palette(): array
    {
        return $this->palette;
    }

    /**
     * @param array<string, mixed> $settings
     */
    public function field(string $kind, string $label, array $settings): \stdClass
    {
        $field = clone ($this->controls[$kind] ?? throw FormException::invalidDesign('Unknown form control: ' . $kind));
        $control = $field->{'x-shopwell-control'} ?? null;
        if ($control !== null) {
            $blueprint = $this->blueprints[$control] ?? throw FormException::invalidDesign('Unknown form control: ' . $control);
            foreach ($blueprint->getConstraints($settings) as $keyword => $value) {
                $field->{$keyword} = $value;
            }
        }
        if ($settings !== []) {
            $field->{'x-shopwell-settings'} = (object) $settings;
        } else {
            unset($field->{'x-shopwell-settings'});
        }
        if (($field->title ?? null) !== $label) {
            unset($field->{'x-shopwell-label-snippet'});
        }
        $field->title = $label;

        return $field;
    }

    /**
     * @return array<string, array{type: string, snippet: ?string, previewComponent: ?string, settingsComponent: ?string, visibilityOptionsSetting: ?string, settingsProps?: array<string, mixed>}>
     */
    public function controls(): array
    {
        $result = [];
        foreach ($this->controls as $kind => $schema) {
            $control = $this->blueprints[$schema->{'x-shopwell-control'} ?? ''] ?? null;
            $settingsProps = $control?->getSettingsProps() ?? [];
            $result[$kind] = [
                ...($settingsProps !== [] ? ['settingsProps' => $settingsProps] : []),
                'type' => $schema->type,
                'snippet' => $schema->{'x-shopwell-label-snippet'} ?? null,
                'previewComponent' => $control?->previewComponent,
                'settingsComponent' => $control?->settingsComponent,
                'visibilityOptionsSetting' => $control?->visibilityOptionsSetting,
            ];
        }

        return $result;
    }
}
