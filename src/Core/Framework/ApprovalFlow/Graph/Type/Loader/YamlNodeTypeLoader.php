<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Specification\NodeTypeSpecification;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\Filesystem\Exception\IOExceptionInterface;
use Symfony\Component\Filesystem\Filesystem;
use Symfony\Component\Finder\Finder;
use Symfony\Component\Yaml\Exception\ParseException;
use Symfony\Component\Yaml\Yaml;

/**
 * @internal
 */
#[Package('framework')]
class YamlNodeTypeLoader implements NodeTypeLoader
{
    private const FIELDS = ['type', 'version', 'labelSnippet', 'configurationSchema', 'draftConfigurationSchema', 'ports', 'allowedEffects', 'outputPortsFrom'];

    /**
     * @param list<NodeTypeSourceDirectory> $directories
     */
    public function __construct(
        private readonly Filesystem $filesystem,
        private readonly array $directories,
    ) {
    }

    public function load(): array
    {
        $types = [];
        foreach ($this->directories as $directory) {
            if (!$this->filesystem->exists($directory->path)) {
                continue;
            }
            $files = (new Finder())->files()->in($directory->path)->depth(0)->name(['*.yaml', '*.yml'])->sortByName();
            foreach ($files as $file) {
                $source = $directory->source . ':' . $file->getFilename();
                try {
                    $data = Yaml::parse($this->filesystem->readFile($file->getPathname()), Yaml::PARSE_OBJECT_FOR_MAP);
                } catch (ParseException $exception) {
                    throw ApprovalFlowException::invalidNodeType($source, 'declaration is not valid YAML', $exception);
                } catch (IOExceptionInterface $exception) {
                    throw ApprovalFlowException::invalidNodeType($source, 'declaration could not be read', $exception);
                }
                $types[] = $this->loadSpecification($data, $directory->path, $source);
            }
        }

        return $types;
    }

    private function loadSpecification(mixed $data, string $directory, string $source): NodeTypeSpecification
    {
        if (!$data instanceof \stdClass) {
            throw ApprovalFlowException::invalidNodeType($source, 'declaration must be a map');
        }
        $data = get_object_vars($data);
        if (array_diff(array_keys($data), self::FIELDS) !== []) {
            throw ApprovalFlowException::invalidNodeType($source, 'Unknown declaration field');
        }
        foreach (['type', 'version', 'labelSnippet', 'configurationSchema'] as $field) {
            if (!isset($data[$field]) || !\is_string($data[$field])) {
                throw ApprovalFlowException::invalidNodeType($source, $field . ' must be a string');
            }
        }
        $schema = $this->readSchema($directory, $data['configurationSchema'], $source, 'configurationSchema');
        $ports = $data['ports'] ?? null;
        if (!$ports instanceof \stdClass || get_object_vars($ports) === []) {
            throw ApprovalFlowException::invalidNodeType($source, 'ports must be a named map');
        }
        $ports = get_object_vars($ports);
        foreach ($ports as $id => $direction) {
            if (!\is_string($id) || $id === '' || !\in_array($direction, ['input', 'output'], true)) {
                throw ApprovalFlowException::invalidNodeType($source, 'ports must map names to input or output');
            }
        }

        $outputPortsFrom = $data['outputPortsFrom'] ?? null;
        if ($outputPortsFrom !== null && !\is_string($outputPortsFrom)) {
            throw ApprovalFlowException::invalidNodeType($source, 'outputPortsFrom must name a configuration property');
        }

        $effects = $data['allowedEffects'] ?? null;
        if (!\is_array($effects) || $effects === [] || !array_is_list($effects)) {
            throw ApprovalFlowException::invalidNodeType($source, 'allowedEffects must be a nonempty list of effect types');
        }
        $allowedEffects = [];
        foreach ($effects as $effect) {
            $kind = \is_string($effect) ? NodeEffectType::tryFrom($effect) : null;
            if ($kind === null) {
                throw ApprovalFlowException::invalidNodeType($source, 'allowedEffects contains an unknown effect type');
            }
            $allowedEffects[] = $kind;
        }

        $draftSchema = null;
        if (\array_key_exists('draftConfigurationSchema', $data)) {
            $draftSchema = $this->readSchema($directory, $data['draftConfigurationSchema'], $source, 'draftConfigurationSchema');
        }

        return new NodeTypeSpecification(
            $data['type'],
            $data['version'],
            $data['labelSnippet'],
            $source,
            $schema,
            $ports,
            $allowedEffects,
            $draftSchema,
            $outputPortsFrom,
        );
    }

    private function readSchema(string $directory, mixed $filename, string $source, string $field): string
    {
        if (!\is_string($filename) || !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.json$/D', $filename)) {
            throw ApprovalFlowException::invalidNodeType($source, $field . ' must name a JSON file beside the declaration');
        }
        $path = $this->filesystem->readlink($directory . '/' . $filename, canonicalize: true);
        if ($path === null) {
            throw ApprovalFlowException::invalidNodeType($source, $field . ' file is missing');
        }
        if (\dirname($path) !== $this->filesystem->readlink($directory, canonicalize: true)) {
            throw ApprovalFlowException::invalidNodeType($source, $field . ' must resolve to a JSON file beside the declaration');
        }

        try {
            return $this->filesystem->readFile($path);
        } catch (IOExceptionInterface $exception) {
            throw ApprovalFlowException::invalidNodeType($source, $field . ' could not be read', $exception);
        }
    }
}
