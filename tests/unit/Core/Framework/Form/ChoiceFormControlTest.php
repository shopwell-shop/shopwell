<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\Design\ChoiceFormControl;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ChoiceFormControl::class)]
class ChoiceFormControlTest extends TestCase
{
    public function testChoiceConstraintsRetainStableValuesAndTitles(): void
    {
        $settings = ['options' => [['value' => 'rail', 'label' => 'Train']]];
        $choices = ['oneOf' => [['const' => 'rail', 'title' => 'Train']]];
        static::assertSame($choices, (new ChoiceFormControl('singleChoice', 'regular-circle', false))->getConstraints($settings));
        static::assertSame([
            'items' => ['type' => 'string', ...$choices],
            'minItems' => 1,
            'uniqueItems' => true,
        ], (new ChoiceFormControl('multiChoice', 'regular-check-square', true))->getConstraints($settings));
    }

    /**
     * @param array<string, mixed> $settings
     */
    #[DataProvider('invalidOptions')]
    public function testRejectsInvalidOptions(array $settings, string $reason): void
    {
        $this->expectExceptionObject(FormException::invalidDesign($reason));
        (new ChoiceFormControl('singleChoice', 'regular-circle', false))->getConstraints($settings);
    }

    /**
     * @return iterable<string, array{array<string, mixed>, string}>
     */
    public static function invalidOptions(): iterable
    {
        yield 'no options' => [[], 'A choice field needs at least one option.'];
        yield 'missing label' => [['options' => [['value' => 'rail', 'label' => ' ']]], 'Each option needs a value and a label.'];
        yield 'duplicate value' => [['options' => [['value' => 'rail', 'label' => 'Train'], ['value' => 'rail', 'label' => 'Rail']]], 'Duplicate option value: rail'];
    }
}
