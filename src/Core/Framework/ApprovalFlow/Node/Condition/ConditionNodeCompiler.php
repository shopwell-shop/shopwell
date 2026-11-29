<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompiler;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Branch from ConditionNodeConfiguration
 *
 * @internal
 */
#[Package('framework')]
class ConditionNodeCompiler implements NodeCompiler
{
    public function __construct(
        private readonly NodeTypeRegistry $nodeTypes,
        private readonly GraphJsonDecoder $jsonDecoder,
        private readonly GraphSchemaValidator $schemas,
        private readonly ConditionOperatorRegistry $operators,
        private readonly ConditionRuleValidator $rules,
    ) {
    }

    public function getTypes(): array
    {
        return [ConditionNodeConfiguration::TYPE => [ConditionNodeConfiguration::VERSION]];
    }

    public function compile(string $type, string $version, string $configurationJson): ConditionNodeConfiguration
    {
        try {
            $configuration = $this->jsonDecoder->decode($configurationJson);
        } catch (GraphJsonException $exception) {
            $violation = $exception->violation;
            throw ApprovalFlowException::invalidNodeConfiguration($type, $version, $violation->path, $violation->message, $exception);
        }
        $specification = $this->nodeTypes->get($type, $version);
        $violations = $this->schemas->validate($configuration, $specification->configurationSchema);
        if ($violations !== []) {
            $violation = $violations[0];
            throw ApprovalFlowException::invalidNodeConfiguration($type, $version, $violation->path, $violation->message);
        }

        /** @var object{branches: non-empty-list<Branch>} $configuration */
        $classes = [];
        foreach (ConditionNodeConfiguration::comparisons($configuration->branches) as $path => $rule) {
            $violation = $this->rules->violations($rule, $path)[0] ?? null;
            if ($violation !== null) {
                throw ApprovalFlowException::invalidNodeConfiguration($type, $version, $violation->path, $violation->message);
            }

            $class = $this->operators->get($rule->operator)::class;
            $classes[$class] = $class;
        }

        return new ConditionNodeConfiguration($configuration->branches, array_values($classes));
    }
}
